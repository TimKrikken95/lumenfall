namespace Lumenfall.Engine;

/// <summary>
/// The RTP model. For a reachable multiplier M the probability of reaching it is exactly RTP / M,
/// so cashing out at any reachable state returns exactly RTP, independent of the chosen paths.
/// </summary>
public static class ProgressionMath
{
    public static int NextMultiplier(GameRules rules, int currentHundredths, PathProfile path)
    {
        var next = (long)currentHundredths * path.MultiplierFactorBps / GameRules.BasisPoints;
        next = Math.Max(next, currentHundredths + 1L);
        return (int)Math.Min(next, rules.MaxMultiplierHundredths);
    }

    /// <summary>
    /// Conditional success probability for moving from the current multiplier to the next one.
    /// The first passage carries the house edge; later passages are priced fairly.
    /// </summary>
    public static Probability SuccessProbability(GameRules rules, int checkpoint, int currentHundredths, int nextHundredths)
    {
        long numerator = checkpoint == 0 ? rules.TargetRtpBps : currentHundredths * 100L;
        long denominator = nextHundredths * 100L;
        return new Probability(numerator, denominator);
    }

    public static long Payout(long betCents, int multiplierHundredths) =>
        checked(betCents * multiplierHundredths / 100);
}
