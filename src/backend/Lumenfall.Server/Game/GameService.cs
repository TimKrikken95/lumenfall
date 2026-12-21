using Lumenfall.Engine;
using Lumenfall.Server.Contracts;

namespace Lumenfall.Server.Game;

public sealed record GameServiceOptions
{
    public long StartingBalanceCents { get; init; } = 100_000;

    public int HistorySize { get; init; } = 20;

    public int IdempotencyCacheSize { get; init; } = 100;

    /// <summary>An active round without player actions for this long is settled by <see cref="GameService.SettleAbandonedRounds"/>.</summary>
    public TimeSpan AbandonedRoundTimeout { get; init; } = TimeSpan.FromMinutes(30);

    public TimeSpan AbandonedRoundSweepInterval { get; init; } = TimeSpan.FromMinutes(1);
}

public sealed record SettledRound(Guid PlayerId, GameSnapshotDto Snapshot);

/// <summary>
/// Application service around the engine: balance bookkeeping, idempotency and serialisation per player.
/// It is the only component that mutates player state, and every change is persisted before it is returned.
/// </summary>
public sealed class GameService(
    GameRules rules,
    IOutcomeSource outcomes,
    IPlayerStore store,
    GameServiceOptions options,
    TimeProvider time)
{
    private long _roundCounter = store.GetLastRoundNumber();

    public GameSnapshotDto GetSnapshot(Guid playerId) => WithPlayer(playerId, BuildSnapshot);

    public ActionResponseDto StartRound(Guid playerId, StartRoundRequest request) =>
        Execute(playerId, request.ActionId, player =>
        {
            if (player.ActiveRound is not null)
            {
                throw new GameRuleException(GameErrorCode.RoundAlreadyActive, "Finish the current round first.");
            }

            Round.ValidateBet(request.BetCents, rules);
            if (request.BetCents > player.BalanceCents)
            {
                throw new GameRuleException(GameErrorCode.InsufficientBalance, "Not enough credits for this bet.");
            }

            var round = Round.Start(Guid.NewGuid(), request.BetCents, rules);
            player.BalanceCents -= request.BetCents;
            player.ActiveRound = new RoundRecord(round, Interlocked.Increment(ref _roundCounter), time.GetUtcNow());
            return null;
        });

    public ActionResponseDto ChoosePath(Guid playerId, ChoosePathRequest request) =>
        Execute(playerId, request.ActionId, player =>
        {
            var record = RequireActiveRound(player, request.RoundId);
            if (!Enum.IsDefined(request.Path))
            {
                throw new GameRuleException(GameErrorCode.UnknownPath, $"Unknown path '{request.Path}'.");
            }

            var step = record.Round.ChoosePath(request.Path, request.Checkpoint, outcomes);
            record.LastActionAt = time.GetUtcNow();
            SettleIfEnded(player, record);
            return ToDto(step);
        });

    public ActionResponseDto CashOut(Guid playerId, CashOutRequest request) =>
        Execute(playerId, request.ActionId, player =>
        {
            var record = RequireActiveRound(player, request.RoundId);
            record.Round.CashOut(request.Checkpoint);
            record.LastActionAt = time.GetUtcNow();
            SettleIfEnded(player, record);
            return null;
        });

    /// <summary>
    /// Settles rounds that have been idle for longer than <see cref="GameServiceOptions.AbandonedRoundTimeout"/>.
    /// Returns the players whose state changed so connected clients can be notified.
    /// </summary>
    public IReadOnlyList<SettledRound> SettleAbandonedRounds()
    {
        var cutoff = time.GetUtcNow() - options.AbandonedRoundTimeout;
        var settled = new List<SettledRound>();

        foreach (var playerId in store.FindPlayersWithActiveRoundIdleSince(cutoff))
        {
            var snapshot = WithPlayer<GameSnapshotDto?>(playerId, player =>
            {
                if (player.ActiveRound is not { } record || record.LastActionAt > cutoff)
                {
                    return null;
                }

                record.Round.SettleAbandoned();
                SettleIfEnded(player, record);
                store.Save(player, record, null);
                return BuildSnapshot(player);
            });

            if (snapshot is not null)
            {
                settled.Add(new SettledRound(playerId, snapshot));
            }
        }

        return settled;
    }

    private ActionResponseDto Execute(Guid playerId, Guid actionId, Func<PlayerState, PassageResultDto?> action) =>
        WithPlayer(playerId, player =>
        {
            if (player.ProcessedActions.TryGetValue(actionId, out var cached))
            {
                return new ActionResponseDto(cached.Accepted, cached.Error, cached.Passage, BuildSnapshot(player));
            }

            ActionResult result;
            try
            {
                result = new ActionResult(true, null, action(player));
            }
            catch (GameRuleException ex)
            {
                result = new ActionResult(false, new GameErrorDto(ex.Code, ex.Message), null);
            }

            Remember(player, actionId, result);
            var touched = result.Accepted ? player.ActiveRound ?? player.LastRound : null;
            store.Save(player, touched, new ProcessedAction(actionId, result, time.GetUtcNow()));
            return new ActionResponseDto(result.Accepted, result.Error, result.Passage, BuildSnapshot(player));
        });

    /// <summary>
    /// Runs <paramref name="work"/> under the player's lock. If anything other than a rule violation fails,
    /// the in-memory state may be ahead of the store, so it is evicted and reloaded on the next access.
    /// </summary>
    private T WithPlayer<T>(Guid playerId, Func<PlayerState, T> work)
    {
        while (true)
        {
            var player = store.GetOrCreate(playerId);
            lock (player.Sync)
            {
                if (player.IsEvicted)
                {
                    continue;
                }

                try
                {
                    return work(player);
                }
                catch
                {
                    store.Evict(player);
                    throw;
                }
            }
        }
    }

    private static RoundRecord RequireActiveRound(PlayerState player, Guid roundId)
    {
        if (player.ActiveRound is { } active && active.Round.Id == roundId)
        {
            return active;
        }

        if (player.LastRound?.Round.Id == roundId)
        {
            throw new GameRuleException(GameErrorCode.RoundNotActive, "This round has already ended.");
        }

        throw new GameRuleException(GameErrorCode.NoActiveRound, "There is no active round with this id.");
    }

    private void SettleIfEnded(PlayerState player, RoundRecord record)
    {
        var round = record.Round;
        if (round.Status == RoundStatus.Active)
        {
            return;
        }

        var endedAt = time.GetUtcNow();
        record.EndedAt = endedAt;
        player.BalanceCents += round.PayoutCents;
        player.ActiveRound = null;
        player.LastRound = record;
        player.History.AddFirst(new HistoryEntry(
            record.Number,
            round.BetCents,
            round.MultiplierHundredths,
            round.PayoutCents,
            round.Status,
            round.EndReason,
            endedAt));

        while (player.History.Count > options.HistorySize)
        {
            player.History.RemoveLast();
        }
    }

    private void Remember(PlayerState player, Guid actionId, ActionResult result)
    {
        player.ProcessedActions[actionId] = result;
        player.ProcessedActionOrder.Enqueue(actionId);
        while (player.ProcessedActionOrder.Count > options.IdempotencyCacheSize)
        {
            player.ProcessedActions.Remove(player.ProcessedActionOrder.Dequeue());
        }
    }

    private GameSnapshotDto BuildSnapshot(PlayerState player)
    {
        var record = player.ActiveRound ?? player.LastRound;
        return new GameSnapshotDto(
            player.BalanceCents,
            record is null ? null : ToDto(record),
            player.History
                .Select(entry => new RoundHistoryDto(
                    entry.RoundNumber,
                    entry.BetCents,
                    entry.MultiplierHundredths,
                    entry.PayoutCents,
                    entry.Status,
                    entry.EndReason,
                    entry.EndedAt))
                .ToList(),
            new GameLimitsDto(
                rules.MinBetCents,
                rules.MaxBetCents,
                rules.BetIncrementCents,
                rules.MaxCheckpoints,
                rules.MaxMultiplierHundredths,
                rules.TargetRtpBps));
    }

    private static RoundDto ToDto(RoundRecord record)
    {
        var round = record.Round;
        return new RoundDto(
            round.Id,
            record.Number,
            round.BetCents,
            round.Checkpoint,
            round.MaxCheckpoints,
            round.MultiplierHundredths,
            round.PotentialPayoutCents,
            round.Status,
            round.EndReason,
            round.CanCashOut,
            round.PayoutCents,
            round.GetPathOptions()
                .Select(option => new PathOptionDto(
                    option.Path,
                    option.Risk,
                    option.MultiplierOnSuccessHundredths,
                    option.SuccessProbability.ToDecimal()))
                .ToList(),
            round.Steps.Select(ToDto).ToList());
    }

    private static PassageResultDto ToDto(PathStep step) =>
        new(step.Checkpoint, step.Path, step.Success, step.MultiplierHundredths);
}
