using System.Collections.Concurrent;
using Lumenfall.Engine;
using Lumenfall.Server.Contracts;
using Lumenfall.Server.Game;
using Microsoft.EntityFrameworkCore;

namespace Lumenfall.Server.Persistence;

/// <summary>
/// Write-through store: players are cached in memory once loaded, and every change is written to SQLite in a
/// single transaction before <see cref="GameService"/> returns it. The database is the source of truth after a restart.
/// Rounds are rebuilt with <see cref="Round.Restore"/>, so stored data is re-validated against the rules.
/// </summary>
public sealed class SqlitePlayerStore(
    IDbContextFactory<LumenfallDbContext> contexts,
    GameRules rules,
    GameServiceOptions options,
    TimeProvider time,
    ILogger<SqlitePlayerStore> logger) : IPlayerStore
{
    private readonly ConcurrentDictionary<Guid, Lazy<PlayerState>> _players = new();

    public PlayerState GetOrCreate(Guid playerId)
    {
        var entry = _players.GetOrAdd(playerId, id => new Lazy<PlayerState>(() => Load(id)));
        try
        {
            return entry.Value;
        }
        catch
        {
            // Lazy caches exceptions; drop the entry so a transient failure is retried on the next access.
            _players.TryRemove(new KeyValuePair<Guid, Lazy<PlayerState>>(playerId, entry));
            throw;
        }
    }

    public void Save(PlayerState player, RoundRecord? round, ProcessedAction? action)
    {
        using var db = contexts.CreateDbContext();
        using var transaction = db.Database.BeginTransaction();

        var entity = db.Players.Find(player.PlayerId);
        if (entity is null)
        {
            db.Players.Add(new PlayerEntity
            {
                Id = player.PlayerId,
                BalanceCents = player.BalanceCents,
                CreatedAt = time.GetUtcNow(),
                ClientSeed = player.ClientSeed,
                NextServerSeed = player.NextServerSeed,
            });
        }
        else
        {
            entity.BalanceCents = player.BalanceCents;
            entity.ClientSeed = player.ClientSeed;
            entity.NextServerSeed = player.NextServerSeed;
        }

        if (round is not null)
        {
            UpsertRound(db, player.PlayerId, round);
        }

        if (action is not null)
        {
            db.ProcessedActions.Add(ToEntity(player.PlayerId, action));
        }

        db.SaveChanges();

        if (action is not null)
        {
            PruneProcessedActions(db, player.PlayerId);
        }

        transaction.Commit();
    }

    public void Evict(PlayerState player)
    {
        player.IsEvicted = true;
        if (_players.TryGetValue(player.PlayerId, out var cached) && cached.IsValueCreated && cached.Value == player)
        {
            _players.TryRemove(new KeyValuePair<Guid, Lazy<PlayerState>>(player.PlayerId, cached));
        }
    }

    public long GetLastRoundNumber()
    {
        using var db = contexts.CreateDbContext();
        return db.Rounds.Max(r => (long?)r.Number) ?? 0;
    }

    public IReadOnlyList<Guid> FindPlayersWithActiveRoundIdleSince(DateTimeOffset cutoff)
    {
        using var db = contexts.CreateDbContext();
        return db.Rounds
            .Where(r => r.Status == RoundStatus.Active && r.LastActionAt <= cutoff)
            .Select(r => r.PlayerId)
            .Distinct()
            .ToList();
    }

    private PlayerState Load(Guid playerId)
    {
        using var db = contexts.CreateDbContext();
        var entity = db.Players.AsNoTracking().SingleOrDefault(p => p.Id == playerId);
        var player = new PlayerState(playerId, entity?.BalanceCents ?? options.StartingBalanceCents);
        if (entity is null)
        {
            return player;
        }

        if (entity.ClientSeed is not null && entity.NextServerSeed is not null)
        {
            player.ClientSeed = entity.ClientSeed;
            player.NextServerSeed = entity.NextServerSeed;
        }

        var active = db.Rounds.AsNoTracking()
            .Include(r => r.Steps)
            .SingleOrDefault(r => r.PlayerId == playerId && r.Status == RoundStatus.Active);
        if (active is not null)
        {
            // A round stored before provably fair existed gets seeds now, so it can continue.
            player.ActiveRound = ToRecord(active, legacySeeds: new RoundSeeds(ProvablyFair.NewServerSeed(), player.ClientSeed));
        }

        var ended = db.Rounds.AsNoTracking()
            .Where(r => r.PlayerId == playerId && r.Status != RoundStatus.Active)
            .OrderByDescending(r => r.Number)
            .Take(options.HistorySize)
            .ToList();
        foreach (var round in ended)
        {
            player.History.AddLast(new HistoryEntry(
                round.Number,
                round.BetCents,
                round.MultiplierHundredths,
                round.PayoutCents,
                round.Status,
                round.EndReason,
                round.EndedAt ?? round.LastActionAt));
        }

        if (active is null && ended.Count > 0)
        {
            player.LastRound = TryRestoreEnded(db, ended[0].Id);
        }

        var actions = db.ProcessedActions.AsNoTracking()
            .Where(a => a.PlayerId == playerId)
            .OrderByDescending(a => a.Sequence)
            .Take(options.IdempotencyCacheSize)
            .ToList();
        foreach (var action in Enumerable.Reverse(actions))
        {
            player.ProcessedActions[action.ActionId] = ToResult(action);
            player.ProcessedActionOrder.Enqueue(action.ActionId);
        }

        return player;
    }

    /// <summary>
    /// The last ended round is only shown in the snapshot. If it no longer replays (for example after a rules
    /// change) it is skipped instead of blocking the player.
    /// </summary>
    private RoundRecord? TryRestoreEnded(LumenfallDbContext db, Guid roundId)
    {
        var entity = db.Rounds.AsNoTracking().Include(r => r.Steps).Single(r => r.Id == roundId);
        try
        {
            return ToRecord(entity);
        }
        catch (InvalidOperationException ex)
        {
            logger.LogWarning(ex, "Skipping last round {RoundId} for player {PlayerId}.", roundId, entity.PlayerId);
            return null;
        }
    }

    private RoundRecord ToRecord(RoundEntity entity, RoundSeeds? legacySeeds = null)
    {
        var round = Round.Restore(
            entity.Id,
            entity.BetCents,
            rules,
            entity.Steps.OrderBy(s => s.Checkpoint).Select(s => new PathStep(s.Checkpoint, s.Path, s.Success, s.MultiplierHundredths)),
            entity.Status,
            entity.EndReason);

        if (round.MultiplierHundredths != entity.MultiplierHundredths || round.PayoutCents != entity.PayoutCents)
        {
            throw new InvalidOperationException($"Persisted round {entity.Id} has a multiplier or payout that does not match its replay.");
        }

        var seeds = entity is { ServerSeed: { } serverSeed, ClientSeed: { } clientSeed } ? new RoundSeeds(serverSeed, clientSeed) : legacySeeds;
        return new RoundRecord(round, entity.Number, entity.StartedAt, seeds)
        {
            LastActionAt = entity.LastActionAt,
            EndedAt = entity.EndedAt,
        };
    }

    private static void UpsertRound(LumenfallDbContext db, Guid playerId, RoundRecord record)
    {
        var round = record.Round;
        var entity = db.Rounds.Include(r => r.Steps).SingleOrDefault(r => r.Id == round.Id);
        if (entity is null)
        {
            entity = new RoundEntity
            {
                Id = round.Id,
                Number = record.Number,
                PlayerId = playerId,
                BetCents = round.BetCents,
                StartedAt = record.StartedAt,
            };
            db.Rounds.Add(entity);
        }

        if (entity.ServerSeed is null && record.Seeds is { } seeds)
        {
            entity.ServerSeed = seeds.ServerSeed;
            entity.ClientSeed = seeds.ClientSeed;
        }

        entity.Status = round.Status;
        entity.EndReason = round.EndReason;
        entity.Checkpoint = round.Checkpoint;
        entity.MultiplierHundredths = round.MultiplierHundredths;
        entity.PayoutCents = round.PayoutCents;
        entity.LastActionAt = record.LastActionAt;
        entity.EndedAt = record.EndedAt;

        foreach (var step in round.Steps.Skip(entity.Steps.Count))
        {
            entity.Steps.Add(new RoundStepEntity
            {
                RoundId = round.Id,
                Checkpoint = step.Checkpoint,
                Path = step.Path,
                Success = step.Success,
                MultiplierHundredths = step.MultiplierHundredths,
            });
        }
    }

    private void PruneProcessedActions(LumenfallDbContext db, Guid playerId)
    {
        var newestToDrop = db.ProcessedActions
            .Where(a => a.PlayerId == playerId)
            .OrderByDescending(a => a.Sequence)
            .Skip(options.IdempotencyCacheSize)
            .Select(a => (long?)a.Sequence)
            .FirstOrDefault();

        if (newestToDrop is { } sequence)
        {
            db.ProcessedActions.Where(a => a.PlayerId == playerId && a.Sequence <= sequence).ExecuteDelete();
        }
    }

    private static ProcessedActionEntity ToEntity(Guid playerId, ProcessedAction action)
    {
        var (accepted, error, passage) = action.Result;
        return new ProcessedActionEntity
        {
            PlayerId = playerId,
            ActionId = action.ActionId,
            Accepted = accepted,
            ErrorCode = error?.Code,
            ErrorMessage = error?.Message,
            PassageFromCheckpoint = passage?.FromCheckpoint,
            PassagePath = passage?.Path,
            PassageSuccess = passage?.Success,
            PassageMultiplierHundredths = passage?.MultiplierHundredths,
            ProcessedAt = action.ProcessedAt,
        };
    }

    private static ActionResult ToResult(ProcessedActionEntity entity) =>
        new(
            entity.Accepted,
            entity.ErrorCode is { } code ? new GameErrorDto(code, entity.ErrorMessage ?? string.Empty) : null,
            entity.PassagePath is { } path
                ? new PassageResultDto(entity.PassageFromCheckpoint!.Value, path, entity.PassageSuccess!.Value, entity.PassageMultiplierHundredths!.Value)
                : null);
}
