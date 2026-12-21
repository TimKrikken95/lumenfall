using Lumenfall.Engine;

namespace Lumenfall.Server.Tests;

/// <summary>Controllable outcome source so tests decide passage results explicitly.</summary>
public sealed class ControlledOutcomeSource : IOutcomeSource, IRoundOutcomeProvider
{
    public bool NextResult { get; set; } = true;

    public List<RoundSeeds> SeedsUsed { get; } = [];

    public bool Succeeds(int checkpoint, Probability probability) => NextResult;

    public IOutcomeSource ForRound(RoundSeeds seeds)
    {
        SeedsUsed.Add(seeds);
        return this;
    }
}
