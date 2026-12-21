using Lumenfall.Engine;

namespace Lumenfall.Engine.Tests;

public class RoundTests
{
    private static readonly GameRules Rules = GameRules.Default;

    [Theory]
    [InlineData(0)]
    [InlineData(99)]
    [InlineData(150)]
    [InlineData(100_100)]
    public void Start_rejects_invalid_bets(long betCents)
    {
        var ex = Assert.Throws<GameRuleException>(() => Round.Start(Guid.NewGuid(), betCents, Rules));
        Assert.Equal(GameErrorCode.InvalidBet, ex.Code);
    }

    [Fact]
    public void Cash_out_is_not_available_before_the_first_passage()
    {
        var round = Round.Start(Guid.NewGuid(), 100, Rules);

        Assert.False(round.CanCashOut);
        var ex = Assert.Throws<GameRuleException>(() => round.CashOut(0));
        Assert.Equal(GameErrorCode.CashOutNotAvailable, ex.Code);
        Assert.Equal(RoundStatus.Active, round.Status);
    }

    [Fact]
    public void First_safe_passage_uses_the_house_edge_probability()
    {
        var round = Round.Start(Guid.NewGuid(), 100, Rules);
        var outcomes = new ScriptedOutcomeSource(true);

        var step = round.ChoosePath(PathId.Safe, 0, outcomes);

        Assert.Equal(new Probability(9_700, 11_000), outcomes.Requested.Single());
        Assert.True(step.Success);
        Assert.Equal(110, round.MultiplierHundredths);
        Assert.Equal(1, round.Checkpoint);
        Assert.True(round.CanCashOut);
    }

    [Fact]
    public void Later_passages_are_priced_fairly_relative_to_the_current_multiplier()
    {
        var round = Round.Start(Guid.NewGuid(), 100, Rules);
        var outcomes = new ScriptedOutcomeSource(true, true);

        round.ChoosePath(PathId.Balanced, 0, outcomes);
        round.ChoosePath(PathId.Risky, 1, outcomes);

        Assert.Equal(new Probability(13_500, 27_000), outcomes.Requested[1]);
        Assert.Equal(270, round.MultiplierHundredths);
    }

    [Fact]
    public void Path_options_expose_the_exact_probability_and_multiplier_of_every_path()
    {
        var round = Round.Start(Guid.NewGuid(), 100, Rules);

        var options = round.GetPathOptions();

        Assert.Collection(
            options,
            safe => Assert.Equal(new PathOption(PathId.Safe, RiskLevel.Low, 110, new Probability(9_700, 11_000)), safe),
            balanced => Assert.Equal(new PathOption(PathId.Balanced, RiskLevel.Medium, 135, new Probability(9_700, 13_500)), balanced),
            risky => Assert.Equal(new PathOption(PathId.Risky, RiskLevel.High, 200, new Probability(9_700, 20_000)), risky));
    }

    [Fact]
    public void A_failed_passage_ends_the_round_without_payout()
    {
        var round = Round.Start(Guid.NewGuid(), 500, Rules);
        var outcomes = new ScriptedOutcomeSource(true, false);

        round.ChoosePath(PathId.Safe, 0, outcomes);
        var step = round.ChoosePath(PathId.Risky, 1, outcomes);

        Assert.False(step.Success);
        Assert.Equal(RoundStatus.Lost, round.Status);
        Assert.Equal(RoundEndReason.PathFailed, round.EndReason);
        Assert.Equal(0, round.PayoutCents);
        Assert.Empty(round.GetPathOptions());
        Assert.Equal(GameErrorCode.RoundNotActive, Assert.Throws<GameRuleException>(() => round.CashOut(1)).Code);
        Assert.Equal(GameErrorCode.RoundNotActive, Assert.Throws<GameRuleException>(() => round.ChoosePath(PathId.Safe, 1, outcomes)).Code);
    }

    [Fact]
    public void Actions_for_a_stale_checkpoint_are_rejected()
    {
        var round = Round.Start(Guid.NewGuid(), 100, Rules);
        round.ChoosePath(PathId.Safe, 0, new AlwaysSucceeds());

        Assert.Equal(GameErrorCode.CheckpointMismatch, Assert.Throws<GameRuleException>(() => round.ChoosePath(PathId.Safe, 0, new AlwaysSucceeds())).Code);
        Assert.Equal(GameErrorCode.CheckpointMismatch, Assert.Throws<GameRuleException>(() => round.CashOut(0)).Code);
        Assert.Equal(1, round.Checkpoint);
    }

    [Fact]
    public void Cash_out_pays_bet_times_multiplier_exactly_and_ends_the_round()
    {
        var round = Round.Start(Guid.NewGuid(), 2_500, Rules);
        round.ChoosePath(PathId.Balanced, 0, new AlwaysSucceeds());
        round.ChoosePath(PathId.Balanced, 1, new AlwaysSucceeds());

        var payout = round.CashOut(2);

        Assert.Equal(182, round.MultiplierHundredths);
        Assert.Equal(4_550, payout);
        Assert.Equal(RoundStatus.CashedOut, round.Status);
        Assert.Equal(RoundEndReason.PlayerCashOut, round.EndReason);
        Assert.Equal(GameErrorCode.RoundNotActive, Assert.Throws<GameRuleException>(() => round.CashOut(2)).Code);
    }

    [Fact]
    public void Round_settles_automatically_at_the_final_checkpoint()
    {
        var rules = Rules with { MaxCheckpoints = 2 };
        var round = Round.Start(Guid.NewGuid(), 100, rules);

        round.ChoosePath(PathId.Safe, 0, new AlwaysSucceeds());
        round.ChoosePath(PathId.Safe, 1, new AlwaysSucceeds());

        Assert.Equal(RoundStatus.CashedOut, round.Status);
        Assert.Equal(RoundEndReason.FinalCheckpoint, round.EndReason);
        Assert.Equal(121, round.PayoutCents);
    }

    [Fact]
    public void Round_settles_automatically_at_the_multiplier_cap()
    {
        var rules = Rules with { MaxMultiplierHundredths = 300 };
        var round = Round.Start(Guid.NewGuid(), 100, rules);
        var outcomes = new ScriptedOutcomeSource(true, true);

        round.ChoosePath(PathId.Risky, 0, outcomes);
        round.ChoosePath(PathId.Risky, 1, outcomes);

        Assert.Equal(new Probability(20_000, 30_000), outcomes.Requested[1]);
        Assert.Equal(300, round.MultiplierHundredths);
        Assert.Equal(RoundEndReason.MaxMultiplier, round.EndReason);
        Assert.Equal(300, round.PayoutCents);
    }

    [Fact]
    public void An_abandoned_round_before_the_first_passage_is_voided_and_refunded()
    {
        var round = Round.Start(Guid.NewGuid(), 700, Rules);

        var payout = round.SettleAbandoned();

        Assert.Equal(700, payout);
        Assert.Equal(RoundStatus.Voided, round.Status);
        Assert.Equal(RoundEndReason.Voided, round.EndReason);
        Assert.Equal(GameErrorCode.RoundNotActive, Assert.Throws<GameRuleException>(() => round.SettleAbandoned()).Code);
    }

    [Fact]
    public void An_abandoned_round_after_a_passage_is_cashed_out_at_the_current_multiplier()
    {
        var round = Round.Start(Guid.NewGuid(), 1_000, Rules);
        round.ChoosePath(PathId.Balanced, 0, new AlwaysSucceeds());

        var payout = round.SettleAbandoned();

        Assert.Equal(1_350, payout);
        Assert.Equal(RoundStatus.CashedOut, round.Status);
        Assert.Equal(RoundEndReason.AutoCashOut, round.EndReason);
    }

    [Theory]
    [InlineData(RoundStatus.Active, null)]
    [InlineData(RoundStatus.CashedOut, RoundEndReason.PlayerCashOut)]
    [InlineData(RoundStatus.CashedOut, RoundEndReason.AutoCashOut)]
    public void Restore_replays_recorded_passages_without_drawing_outcomes(RoundStatus status, RoundEndReason? endReason)
    {
        var original = Round.Start(Guid.NewGuid(), 1_000, Rules);
        original.ChoosePath(PathId.Balanced, 0, new AlwaysSucceeds());
        original.ChoosePath(PathId.Risky, 1, new AlwaysSucceeds());

        var restored = Round.Restore(original.Id, 1_000, Rules, original.Steps, status, endReason);

        Assert.Equal(2, restored.Checkpoint);
        Assert.Equal(270, restored.MultiplierHundredths);
        Assert.Equal(status, restored.Status);
        Assert.Equal(status == RoundStatus.Active ? 0 : 2_700, restored.PayoutCents);
        Assert.Equal(original.Steps, restored.Steps);
    }

    [Fact]
    public void Restore_replays_a_lost_round()
    {
        var steps = new[] { new PathStep(0, PathId.Safe, true, 110), new PathStep(1, PathId.Risky, false, 110) };

        var restored = Round.Restore(Guid.NewGuid(), 100, Rules, steps, RoundStatus.Lost, RoundEndReason.PathFailed);

        Assert.Equal(RoundStatus.Lost, restored.Status);
        Assert.Equal(0, restored.PayoutCents);
    }

    [Fact]
    public void Restore_rejects_data_that_does_not_match_the_rules()
    {
        var tampered = new[] { new PathStep(0, PathId.Safe, true, 500) };
        var wrongStatus = new[] { new PathStep(0, PathId.Safe, false, 100) };

        Assert.Throws<InvalidOperationException>(() =>
            Round.Restore(Guid.NewGuid(), 100, Rules, tampered, RoundStatus.Active, null));
        Assert.Throws<InvalidOperationException>(() =>
            Round.Restore(Guid.NewGuid(), 100, Rules, wrongStatus, RoundStatus.CashedOut, RoundEndReason.PlayerCashOut));
    }
}
