using Lumenfall.Engine;

namespace Lumenfall.Server.Tests;

/// <summary>Controllable outcome source so tests decide passage results explicitly.</summary>
public sealed class ControlledOutcomeSource : IOutcomeSource
{
    public bool NextResult { get; set; } = true;

    public bool Succeeds(Probability probability) => NextResult;
}
