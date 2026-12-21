using Lumenfall.Engine;

namespace Lumenfall.Server.Contracts;

public sealed record StartRoundRequest(Guid ActionId, long BetCents);

public sealed record ChoosePathRequest(Guid ActionId, Guid RoundId, int Checkpoint, PathId Path);

public sealed record CashOutRequest(Guid ActionId, Guid RoundId, int Checkpoint);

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
    IReadOnlyList<PassageResultDto> Steps);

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
    int TargetRtpBps);

public sealed record GameSnapshotDto(
    long BalanceCents,
    RoundDto? Round,
    IReadOnlyList<RoundHistoryDto> History,
    GameLimitsDto Limits);
