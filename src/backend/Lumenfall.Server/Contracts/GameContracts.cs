using Lumenfall.Engine;

namespace Lumenfall.Server.Contracts;

public sealed record StartRoundRequest(Guid ActionId, long BetCents);

public sealed record ChoosePathRequest(Guid ActionId, Guid RoundId, int Checkpoint, PathId Path);

public sealed record CashOutRequest(Guid ActionId, Guid RoundId, int Checkpoint);

public sealed record SetClientSeedRequest(Guid ActionId, string ClientSeed);

public sealed record GameErrorDto(GameErrorCode Code, string Message);

/// <summary>Result of the most recent passage, so the client can animate exactly what the server decided.</summary>
public sealed record PassageResultDto(int FromCheckpoint, PathId Path, bool Success, int MultiplierHundredths);

public sealed record ActionResponseDto(bool Accepted, GameErrorDto? Error, PassageResultDto? Passage, GameSnapshotDto Snapshot);

public sealed record PathOptionDto(PathId Path, RiskLevel Risk, int MultiplierOnSuccessHundredths, decimal SuccessProbability);

public sealed record RoundDto(
    Guid RoundId,
    long RoundNumber,
    long BetCents,
    int Checkpoint,
    int MaxCheckpoints,
    int MultiplierHundredths,
    long PotentialPayoutCents,
    RoundStatus Status,
    RoundEndReason? EndReason,
    bool CanCashOut,
    long PayoutCents,
    IReadOnlyList<PathOptionDto> PathOptions,
    IReadOnlyList<PassageResultDto> Steps,
    RoundSeedsDto? Seeds);

/// <summary>Seeds of a round. <see cref="ServerSeed"/> stays null until the round has ended.</summary>
public sealed record RoundSeedsDto(string ServerSeedHash, string ClientSeed, string? ServerSeed);

/// <summary>Commitment for the player's next round: its server seed is fixed and only the hash is published.</summary>
public sealed record FairnessDto(string ClientSeed, string NextServerSeedHash);

/// <summary>Public path rule, so a client can recompute every success probability itself.</summary>
public sealed record PathRuleDto(PathId Path, int MultiplierFactorBps);

public sealed record RoundHistoryDto(
    long RoundNumber,
    long BetCents,
    int MultiplierHundredths,
    long PayoutCents,
    RoundStatus Status,
    RoundEndReason? EndReason,
    DateTimeOffset EndedAt);

public sealed record GameLimitsDto(
    long MinBetCents,
    long MaxBetCents,
    long BetIncrementCents,
    int MaxCheckpoints,
    int MaxMultiplierHundredths,
    int TargetRtpBps,
    IReadOnlyList<PathRuleDto> Paths);

public sealed record GameSnapshotDto(
    long BalanceCents,
    RoundDto? Round,
    IReadOnlyList<RoundHistoryDto> History,
    FairnessDto Fairness,
    GameLimitsDto Limits);
