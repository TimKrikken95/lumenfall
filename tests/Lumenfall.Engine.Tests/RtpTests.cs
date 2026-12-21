using Lumenfall.Engine;
using Lumenfall.Simulation;

namespace Lumenfall.Engine.Tests;

public class RtpTests
{
    [Theory]
    [InlineData(9_700)]
    [InlineData(9_500)]
    public void Every_deterministic_strategy_returns_exactly_the_target_rtp(int targetRtpBps)
    {
        var rules = GameRules.Default with { TargetRtpBps = targetRtpBps };

        var report = RtpAnalyzer.AnalyzeAllDeterministicStrategies(rules);

        var expected = ExactFraction.Reduce(targetRtpBps, GameRules.BasisPoints);
        Assert.Equal(88_572, report.StrategiesEvaluated);
        Assert.Equal(expected, report.MinimumRtp);
        Assert.Equal(expected, report.MaximumRtp);
        Assert.Equal(100_000, report.MaximumMultiplierHundredths);
    }

    [Fact]
    public void Rtp_stays_exact_when_the_cap_truncates_a_risky_passage()
    {
        var rules = GameRules.Default with { MaxMultiplierHundredths = 300 };

        var rtp = RtpAnalyzer.TheoreticalRtp(rules, [PathId.Risky, PathId.Risky]);

        Assert.Equal(ExactFraction.Reduce(97, 100), rtp);
    }

    [Fact]
    public void Cashing_out_without_a_passage_is_not_a_valid_strategy()
    {
        Assert.Throws<ArgumentException>(() => RtpAnalyzer.TheoreticalRtp(GameRules.Default, []));
    }

    [Theory]
    [MemberData(nameof(Strategies))]
    public void Seeded_simulation_agrees_with_the_theoretical_rtp(IPlayerStrategy strategy)
    {
        var report = SimulationRunner.Run(GameRules.Default, strategy, new SimulationOptions(200_000, Seed: 42));

        Assert.Equal(200_000, report.Rounds);
        Assert.Equal(0.97, report.TheoreticalRtp);
        Assert.InRange(Math.Abs(report.ZScore), 0, 4.5);
        Assert.Equal(report.Rounds, report.OutcomeDistribution.Values.Sum());
    }

    [Theory]
    [MemberData(nameof(Strategies))]
    public void Provably_fair_draws_agree_with_the_theoretical_rtp(IPlayerStrategy strategy)
    {
        var report = SimulationRunner.Run(GameRules.Default, strategy, new SimulationOptions(200_000, Seed: 42, OutcomeMode.ProvablyFair));

        Assert.InRange(Math.Abs(report.ZScore), 0, 4.5);
    }

    [Fact]
    public void Seeded_simulation_is_reproducible()
    {
        var strategy = new TargetMultiplierStrategy(PathId.Balanced, 200);
        var options = new SimulationOptions(50_000, Seed: 7);

        var first = SimulationRunner.Run(GameRules.Default, strategy, options);
        var second = SimulationRunner.Run(GameRules.Default, strategy, options);

        Assert.Equal(first.TotalPayoutCents, second.TotalPayoutCents);
    }

    public static TheoryData<IPlayerStrategy> Strategies()
    {
        var data = new TheoryData<IPlayerStrategy>();
        data.Add(new TargetMultiplierStrategy(PathId.Safe, 150));
        data.Add(new TargetMultiplierStrategy(PathId.Balanced, 200));
        data.Add(new TargetMultiplierStrategy(PathId.Risky, 500));
        data.Add(new RandomPlayerStrategy(0.25));
        return data;
    }
}
