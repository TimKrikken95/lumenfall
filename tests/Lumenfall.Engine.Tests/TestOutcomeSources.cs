using Lumenfall.Engine;

namespace Lumenfall.Engine.Tests;

/// <summary>Deterministic outcome source for tests: replays a scripted sequence of results.</summary>
internal sealed class ScriptedOutcomeSource(params bool[] results) : IOutcomeSource
{
    private readonly Queue<bool> _results = new(results);

    public List<Probability> Requested { get; } = [];

    public bool Succeeds(Probability probability)
    {
        Requested.Add(probability);
        return _results.Dequeue();
    }
}

internal sealed class AlwaysSucceeds : IOutcomeSource
{
    public bool Succeeds(Probability probability) => true;
}
