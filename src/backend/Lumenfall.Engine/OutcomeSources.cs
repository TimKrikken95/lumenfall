using System.Security.Cryptography;

namespace Lumenfall.Engine;

public interface IOutcomeSource
{
    /// <summary>Decides the passage from <paramref name="checkpoint"/>, succeeding with exactly <paramref name="probability"/>.</summary>
    bool Succeeds(int checkpoint, Probability probability);
}

/// <summary>Supplies the outcome source for a round from its committed seeds.</summary>
public interface IRoundOutcomeProvider
{
    IOutcomeSource ForRound(RoundSeeds seeds);
}

/// <summary>Independent draws from the OS cryptographic RNG (simulations; not verifiable by players).</summary>
public sealed class CryptoOutcomeSource : IOutcomeSource
{
    public bool Succeeds(int checkpoint, Probability probability) =>
        RandomNumberGenerator.GetInt32((int)probability.Denominator) < probability.Numerator;
}

/// <summary>Reproducible, non-cryptographic source for simulations only.</summary>
public sealed class SeededOutcomeSource(int seed) : IOutcomeSource
{
    private readonly Random _random = new(seed);

    public bool Succeeds(int checkpoint, Probability probability) =>
        _random.NextInt64(probability.Denominator) < probability.Numerator;
}
