using System.Numerics;

namespace Lumenfall.Engine;

public readonly record struct ExactFraction(BigInteger Numerator, BigInteger Denominator)
{
    public decimal ToDecimal() => (decimal)Numerator / (decimal)Denominator;

    public static ExactFraction Reduce(BigInteger numerator, BigInteger denominator)
    {
        var gcd = BigInteger.GreatestCommonDivisor(numerator, denominator);
        return gcd.IsZero ? new(0, 1) : new(numerator / gcd, denominator / gcd);
    }
}

public sealed record StrategySpaceReport(
    long StrategiesEvaluated,
    ExactFraction MinimumRtp,
    ExactFraction MaximumRtp,
    int MaximumMultiplierHundredths);

/// <summary>
/// Exact (non-simulated) RTP analysis. Because a round has a single live history,
/// every deterministic strategy is a path sequence followed by a cash-out (or an automatic settlement).
/// Randomised strategies are mixtures of these, so their RTP lies within the same bounds.
/// </summary>
public static class RtpAnalyzer
{
    public static ExactFraction TheoreticalRtp(GameRules rules, IReadOnlyList<PathId> pathSequence)
    {
        rules.Validate();
        BigInteger numerator = 1;
        BigInteger denominator = 1;
        var multiplier = GameRules.StartMultiplierHundredths;
        var checkpoint = 0;

        foreach (var pathId in pathSequence)
        {
            if (checkpoint >= rules.MaxCheckpoints || multiplier >= rules.MaxMultiplierHundredths)
            {
                break;
            }

            var next = ProgressionMath.NextMultiplier(rules, multiplier, rules.GetPath(pathId));
            var probability = ProgressionMath.SuccessProbability(rules, checkpoint, multiplier, next);
            numerator *= probability.Numerator;
            denominator *= probability.Denominator;
            multiplier = next;
            checkpoint++;
        }

        if (checkpoint == 0)
        {
            throw new ArgumentException("A strategy must take at least one passage before cashing out.", nameof(pathSequence));
        }

        return ExactFraction.Reduce(numerator * multiplier, denominator * 100);
    }

    public static StrategySpaceReport AnalyzeAllDeterministicStrategies(GameRules rules)
    {
        rules.Validate();
        long count = 0;
        ExactFraction? min = null;
        ExactFraction? max = null;
        var maxMultiplier = 0;

        void Visit(int checkpoint, int multiplier, BigInteger numerator, BigInteger denominator)
        {
            foreach (var path in rules.Paths)
            {
                var next = ProgressionMath.NextMultiplier(rules, multiplier, path);
                var probability = ProgressionMath.SuccessProbability(rules, checkpoint, multiplier, next);
                var n = numerator * probability.Numerator;
                var d = denominator * probability.Denominator;
                var rtp = ExactFraction.Reduce(n * next, d * 100);

                count++;
                min = min is null || Compare(rtp, min.Value) < 0 ? rtp : min;
                max = max is null || Compare(rtp, max.Value) > 0 ? rtp : max;
                maxMultiplier = Math.Max(maxMultiplier, next);

                var settled = checkpoint + 1 >= rules.MaxCheckpoints || next >= rules.MaxMultiplierHundredths;
                if (!settled)
                {
                    Visit(checkpoint + 1, next, n, d);
                }
            }
        }

        Visit(0, GameRules.StartMultiplierHundredths, 1, 1);
        return new StrategySpaceReport(count, min!.Value, max!.Value, maxMultiplier);
    }

    private static int Compare(ExactFraction left, ExactFraction right) =>
        (left.Numerator * right.Denominator).CompareTo(right.Numerator * left.Denominator);
}
