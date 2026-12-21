namespace Lumenfall.Engine;

public sealed record GameRules
{
    public const int BasisPoints = 10_000;
    public const int StartMultiplierHundredths = 100;

    public static GameRules Default { get; } = new();

    /// <summary>Theoretical return to player, in basis points (9_700 = 97.00%).</summary>
    public int TargetRtpBps { get; init; } = 9_700;

    public int MaxCheckpoints { get; init; } = 10;

    /// <summary>Hard win cap. Reaching it ends the round with an automatic cash-out.</summary>
    public int MaxMultiplierHundredths { get; init; } = 100_000;

    public long MinBetCents { get; init; } = 100;

    public long MaxBetCents { get; init; } = 100_000;

    /// <summary>Whole-credit increments keep every payout an exact number of cents.</summary>
    public long BetIncrementCents { get; init; } = 100;

    public IReadOnlyList<PathProfile> Paths { get; init; } =
    [
        new(PathId.Safe, 11_000, RiskLevel.Low),
        new(PathId.Balanced, 13_500, RiskLevel.Medium),
        new(PathId.Risky, 20_000, RiskLevel.High),
    ];

    public PathProfile GetPath(PathId id) =>
        Paths.FirstOrDefault(path => path.Id == id)
        ?? throw new GameRuleException(GameErrorCode.UnknownPath, $"Unknown path '{id}'.");

    public void Validate()
    {
        Require(TargetRtpBps is > 0 and <= BasisPoints, "TargetRtpBps must be in (0, 10000].");
        Require(MaxCheckpoints >= 1, "MaxCheckpoints must be at least 1.");
        Require(MaxMultiplierHundredths > StartMultiplierHundredths, "MaxMultiplierHundredths must exceed 1.00x.");
        Require(MaxMultiplierHundredths <= int.MaxValue / 100, "MaxMultiplierHundredths is too large.");
        Require(BetIncrementCents > 0 && BetIncrementCents % 100 == 0, "BetIncrementCents must be a positive multiple of 100.");
        Require(MinBetCents > 0 && MinBetCents % BetIncrementCents == 0, "MinBetCents must be a positive multiple of BetIncrementCents.");
        Require(MaxBetCents >= MinBetCents && MaxBetCents % BetIncrementCents == 0, "MaxBetCents must be a multiple of BetIncrementCents and at least MinBetCents.");
        Require(Paths.Count > 0, "At least one path is required.");
        Require(Paths.Select(path => path.Id).Distinct().Count() == Paths.Count, "Path ids must be unique.");
        Require(Paths.All(path => path.MultiplierFactorBps > BasisPoints), "Every path factor must exceed 1.00x.");
    }

    private static void Require(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException($"Invalid game rules: {message}");
        }
    }
}
