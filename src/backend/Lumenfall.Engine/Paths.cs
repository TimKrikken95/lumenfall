namespace Lumenfall.Engine;

public enum PathId
{
    Safe,
    Balanced,
    Risky,
}

public enum RiskLevel
{
    Low,
    Medium,
    High,
}

/// <summary>
/// A path multiplies the current multiplier by a fixed factor on success.
/// Its success probability is derived from the RTP model, never configured independently.
/// </summary>
public sealed record PathProfile(PathId Id, int MultiplierFactorBps, RiskLevel Risk);
