namespace Lumenfall.Engine;

public enum GameErrorCode
{
    InvalidBet,
    InsufficientBalance,
    RoundAlreadyActive,
    NoActiveRound,
    RoundNotActive,
    CheckpointMismatch,
    CashOutNotAvailable,
    UnknownPath,
    InvalidClientSeed,
}

public sealed class GameRuleException(GameErrorCode code, string message) : Exception(message)
{
    public GameErrorCode Code { get; } = code;
}
