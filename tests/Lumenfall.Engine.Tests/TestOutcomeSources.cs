using Lumenfall.Engine;

namespace Lumenfall.Engine.Tests;

/// <summary>Deterministic outcome source for tests: replays a scripted sequence of results.</summary>
internal sealed class ScriptedOutcomeSource(params bool[] results) : IOutcomeSource
{
    private readonly Queue<bool> _results = new(results);

    public List<Probability> Requested { get; } = [];

    public List<int> Checkpoints { get; } = [];

    public bool Succeeds(int checkpoint, Probability probability)
    {
        Requested.Add(probability);
        Checkpoints.Add(checkpoint);
        return _results.Dequeue();
    }
}

internal sealed class AlwaysSucceeds : IOutcomeSource
{
    public bool Succeeds(int checkpoint, Probability probability) => true;
}
