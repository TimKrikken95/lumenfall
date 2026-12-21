namespace Lumenfall.Engine;

public enum RoundStatus
{
    Active,
    Lost,
    CashedOut,

    /// <summary>Abandoned before the first passage: the bet is refunded and the round is not a wager.</summary>
    Voided,
}

public enum RoundEndReason
{
    PathFailed,
    PlayerCashOut,
    FinalCheckpoint,
    MaxMultiplier,

    /// <summary>Abandoned after at least one passage: settled at the current multiplier.</summary>
    AutoCashOut,

    /// <summary>Abandoned before the first passage.</summary>
    Voided,
}

public sealed record PathOption(PathId Path, RiskLevel Risk, int MultiplierOnSuccessHundredths, Probability SuccessProbability);

public sealed record PathStep(int Checkpoint, PathId Path, bool Success, int MultiplierHundredths);

/// <summary>
/// Authoritative state machine for a single round. Pure domain logic: no I/O, no presentation.
/// </summary>
public sealed class Round
{
    private readonly GameRules _rules;
    private readonly List<PathStep> _steps = [];

    private Round(Guid id, long betCents, GameRules rules)
    {
        Id = id;
        BetCents = betCents;
        _rules = rules;
        MultiplierHundredths = GameRules.StartMultiplierHundredths;
    }

    public Guid Id { get; }

    public long BetCents { get; }

    public int Checkpoint { get; private set; }

    public int MaxCheckpoints => _rules.MaxCheckpoints;

    public int MultiplierHundredths { get; private set; }

    public RoundStatus Status { get; private set; } = RoundStatus.Active;

    public RoundEndReason? EndReason { get; private set; }

    public long PayoutCents { get; private set; }

    public IReadOnlyList<PathStep> Steps => _steps;

    public bool CanCashOut => Status == RoundStatus.Active && Checkpoint > 0;

    public long PotentialPayoutCents => ProgressionMath.Payout(BetCents, MultiplierHundredths);

    public static Round Start(Guid id, long betCents, GameRules rules)
    {
        rules.Validate();
        ValidateBet(betCents, rules);
        return new Round(id, betCents, rules);
    }

    public static void ValidateBet(long betCents, GameRules rules)
    {
        if (betCents < rules.MinBetCents || betCents > rules.MaxBetCents || betCents % rules.BetIncrementCents != 0)
        {
            throw new GameRuleException(
                GameErrorCode.InvalidBet,
                $"Bet must be between {rules.MinBetCents} and {rules.MaxBetCents} cents in steps of {rules.BetIncrementCents}.");
        }
    }

    public IReadOnlyList<PathOption> GetPathOptions()
    {
        if (Status != RoundStatus.Active)
        {
            return [];
        }

        return _rules.Paths
            .Select(path =>
            {
                var next = ProgressionMath.NextMultiplier(_rules, MultiplierHundredths, path);
                var probability = ProgressionMath.SuccessProbability(_rules, Checkpoint, MultiplierHundredths, next);
                return new PathOption(path.Id, path.Risk, next, probability);
            })
            .ToList();
    }

    /// <summary>
    /// Rebuilds a persisted round by replaying its recorded passages through the same rules.
    /// No random draws happen; inconsistent data (for example after a rules change) throws.
    /// </summary>
    public static Round Restore(
        Guid id,
        long betCents,
        GameRules rules,
        IEnumerable<PathStep> steps,
        RoundStatus status,
        RoundEndReason? endReason)
    {
        var round = Start(id, betCents, rules);
        foreach (var step in steps)
        {
            if (round.Status != RoundStatus.Active || step.Checkpoint != round.Checkpoint)
            {
                throw Inconsistent(id, $"unexpected step at checkpoint {step.Checkpoint}");
            }

            var recorded = round.Resolve(step.Path, step.Success);
            if (recorded.MultiplierHundredths != step.MultiplierHundredths)
            {
                throw Inconsistent(id, $"multiplier {step.MultiplierHundredths} does not match the rules ({recorded.MultiplierHundredths})");
            }
        }

        if (round.Status == RoundStatus.Active)
        {
            switch (endReason)
            {
                case RoundEndReason.PlayerCashOut:
                    round.CashOut(round.Checkpoint);
                    break;
                case RoundEndReason.AutoCashOut or RoundEndReason.Voided:
                    round.SettleAbandoned();
                    break;
            }
        }

        if (round.Status != status || round.EndReason != endReason)
        {
            throw Inconsistent(id, $"replayed state {round.Status}/{round.EndReason} differs from stored {status}/{endReason}");
        }

        return round;
    }

    public PathStep ChoosePath(PathId pathId, int expectedCheckpoint, IOutcomeSource outcomes)
    {
        EnsureActive();
        EnsureCheckpoint(expectedCheckpoint);

        var path = _rules.GetPath(pathId);
        var next = ProgressionMath.NextMultiplier(_rules, MultiplierHundredths, path);
        var probability = ProgressionMath.SuccessProbability(_rules, Checkpoint, MultiplierHundredths, next);
        return Resolve(pathId, outcomes.Succeeds(Checkpoint, probability));
    }

    /// <summary>
    /// Ends a round the player has left unfinished. After at least one passage it is cashed out at the
    /// current multiplier (RTP-neutral, see docs/mathematics.md). Before the first passage it is voided
    /// and the bet is refunded, because no outcome has been drawn yet.
    /// </summary>
    public long SettleAbandoned()
    {
        EnsureActive();

        if (Checkpoint > 0)
        {
            Settle(RoundEndReason.AutoCashOut);
        }
        else
        {
            Status = RoundStatus.Voided;
            EndReason = RoundEndReason.Voided;
            PayoutCents = BetCents;
        }

        return PayoutCents;
    }

    private PathStep Resolve(PathId pathId, bool success)
    {
        var path = _rules.GetPath(pathId);
        var next = ProgressionMath.NextMultiplier(_rules, MultiplierHundredths, path);
        var fromCheckpoint = Checkpoint;

        if (!success)
        {
            Status = RoundStatus.Lost;
            EndReason = RoundEndReason.PathFailed;
            PayoutCents = 0;
        }
        else
        {
            Checkpoint++;
            MultiplierHundredths = next;

            if (MultiplierHundredths >= _rules.MaxMultiplierHundredths)
            {
                Settle(RoundEndReason.MaxMultiplier);
            }
            else if (Checkpoint >= _rules.MaxCheckpoints)
            {
                Settle(RoundEndReason.FinalCheckpoint);
            }
        }

        var step = new PathStep(fromCheckpoint, pathId, success, MultiplierHundredths);
        _steps.Add(step);
        return step;
    }

    public long CashOut(int expectedCheckpoint)
    {
        EnsureActive();
        EnsureCheckpoint(expectedCheckpoint);

        if (!CanCashOut)
        {
            throw new GameRuleException(GameErrorCode.CashOutNotAvailable, "Cash-out is available after the first successful passage.");
        }

        Settle(RoundEndReason.PlayerCashOut);
        return PayoutCents;
    }

    private void Settle(RoundEndReason reason)
    {
        Status = RoundStatus.CashedOut;
        EndReason = reason;
        PayoutCents = PotentialPayoutCents;
    }

    private static InvalidOperationException Inconsistent(Guid id, string detail) =>
        new($"Persisted round {id} cannot be restored: {detail}.");

    private void EnsureActive()
    {
        if (Status != RoundStatus.Active)
        {
            throw new GameRuleException(GameErrorCode.RoundNotActive, $"Round has ended ({Status}).");
        }
    }

    private void EnsureCheckpoint(int expectedCheckpoint)
    {
        if (expectedCheckpoint != Checkpoint)
        {
            throw new GameRuleException(
                GameErrorCode.CheckpointMismatch,
                $"Action targets checkpoint {expectedCheckpoint}, but the round is at checkpoint {Checkpoint}.");
        }
    }
}
