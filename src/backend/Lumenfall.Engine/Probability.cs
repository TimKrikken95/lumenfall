namespace Lumenfall.Engine;

/// <summary>An exact rational probability, so outcomes can be drawn without floating-point bias.</summary>
public readonly record struct Probability
{
    public Probability(long numerator, long denominator)
    {
        if (denominator <= 0 || denominator > int.MaxValue)
        {
            throw new ArgumentOutOfRangeException(nameof(denominator));
        }

        if (numerator < 0 || numerator > denominator)
        {
            throw new ArgumentOutOfRangeException(nameof(numerator));
        }

        Numerator = numerator;
        Denominator = denominator;
    }

    public long Numerator { get; }

    public long Denominator { get; }

    public decimal ToDecimal() => (decimal)Numerator / Denominator;
}
