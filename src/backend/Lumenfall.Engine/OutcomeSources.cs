using System.Security.Cryptography;

namespace Lumenfall.Engine;

public interface IOutcomeSource
{
    bool Succeeds(Probability probability);
}

/// <summary>Production outcome source backed by the OS cryptographic RNG.</summary>
public sealed class CryptoOutcomeSource : IOutcomeSource
{
    public bool Succeeds(Probability probability) =>
        RandomNumberGenerator.GetInt32((int)probability.Denominator) < probability.Numerator;
}

/// <summary>Reproducible, non-cryptographic source for simulations only.</summary>
public sealed class SeededOutcomeSource(int seed) : IOutcomeSource
{
    private readonly Random _random = new(seed);

    public bool Succeeds(Probability probability) =>
        _random.NextInt64(probability.Denominator) < probability.Numerator;
}
