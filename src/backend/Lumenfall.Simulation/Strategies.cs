using Lumenfall.Engine;

namespace Lumenfall.Simulation;

public abstract record StrategyDecision
{
    public sealed record CashOut : StrategyDecision;

    public sealed record Choose(PathId Path) : StrategyDecision;
}

public interface IPlayerStrategy
{
    string Name { get; }

    StrategyDecision Decide(Round round, Random random);
}

/// <summary>Keeps choosing one path and cashes out once the target multiplier is reached.</summary>
public sealed class TargetMultiplierStrategy(PathId path, int targetMultiplierHundredths) : IPlayerStrategy
{
    public string Name => $"{path} until {targetMultiplierHundredths / 100m:0.00}x";

    public StrategyDecision Decide(Round round, Random random) =>
        round.CanCashOut && round.MultiplierHundredths >= targetMultiplierHundredths
            ? new StrategyDecision.CashOut()
            : new StrategyDecision.Choose(path);
}

/// <summary>Never cashes out voluntarily; only the final checkpoint or the win cap ends a successful round.</summary>
public sealed class RideToEndStrategy(PathId path) : IPlayerStrategy
{
    public string Name => $"{path} to the end";

    public StrategyDecision Decide(Round round, Random random) => new StrategyDecision.Choose(path);
}

/// <summary>Chooses random paths and cashes out randomly; models unpredictable real players.</summary>
public sealed class RandomPlayerStrategy(double cashOutChance) : IPlayerStrategy
{
    private static readonly PathId[] AllPaths = Enum.GetValues<PathId>();

    public string Name => $"Random paths, {cashOutChance:P0} cash-out chance";

    public StrategyDecision Decide(Round round, Random random)
    {
        if (round.CanCashOut && random.NextDouble() < cashOutChance)
        {
            return new StrategyDecision.CashOut();
        }

        return new StrategyDecision.Choose(AllPaths[random.Next(AllPaths.Length)]);
    }
}

public static class StandardStrategies
{
    public static IReadOnlyList<IPlayerStrategy> All { get; } =
    [
        new TargetMultiplierStrategy(PathId.Safe, 101),
        new TargetMultiplierStrategy(PathId.Safe, 150),
        new TargetMultiplierStrategy(PathId.Balanced, 200),
        new TargetMultiplierStrategy(PathId.Risky, 500),
        new TargetMultiplierStrategy(PathId.Risky, 5_000),
        new RideToEndStrategy(PathId.Safe),
        new RideToEndStrategy(PathId.Risky),
        new RandomPlayerStrategy(0.25),
    ];
}
