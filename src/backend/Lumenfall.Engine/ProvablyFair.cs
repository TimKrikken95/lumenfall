using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Lumenfall.Engine;

/// <summary>
/// The seeds that fix every outcome of one round. The server seed is secret while the round is active;
/// its SHA-256 hash is published before the round starts, and the seed itself is revealed when it ends.
/// </summary>
public sealed record RoundSeeds(string ServerSeed, string ClientSeed)
{
    public string ServerSeedHash { get; } = ProvablyFair.HashServerSeed(ServerSeed);
}

/// <summary>
/// Provably fair outcome generation. The algorithm is public (see docs/fairness.md) and is reproduced
/// in the browser, so a player can verify every passage once the server seed is revealed.
/// </summary>
public static partial class ProvablyFair
{
    public const int MaxClientSeedLength = 64;

    /// <summary>A fresh 256-bit server seed as 64 lowercase hex characters.</summary>
    public static string NewServerSeed() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));

    /// <summary>A random default client seed. Players may replace it at any time.</summary>
    public static string NewClientSeed() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(8));

    public static bool IsValidClientSeed(string? clientSeed) =>
        clientSeed is not null && ClientSeedPattern().IsMatch(clientSeed);

    /// <summary>The commitment: lowercase hex SHA-256 of the UTF-8 server seed.</summary>
    public static string HashServerSeed(string serverSeed) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(serverSeed)));

    /// <summary>
    /// Draws an exactly uniform integer in [0, <paramref name="denominator"/>) for one checkpoint.
    /// HMAC-SHA256(key = server seed, message = "clientSeed:checkpoint:attempt") yields four big-endian
    /// 64-bit words; a word is accepted when it lies below the largest multiple of the denominator
    /// (rejection sampling, so there is no modulo bias) and the draw is that word modulo the denominator.
    /// </summary>
    public static long Draw(RoundSeeds seeds, int checkpoint, long denominator)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(checkpoint);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(denominator);

        var d = (ulong)denominator;
        var remainder = ((ulong.MaxValue % d) + 1) % d;
        var acceptMax = ulong.MaxValue - remainder;
        var key = Encoding.UTF8.GetBytes(seeds.ServerSeed);
        Span<byte> mac = stackalloc byte[HMACSHA256.HashSizeInBytes];

        for (var attempt = 0; ; attempt++)
        {
            HMACSHA256.HashData(key, Encoding.UTF8.GetBytes($"{seeds.ClientSeed}:{checkpoint}:{attempt}"), mac);
            for (var offset = 0; offset < mac.Length; offset += sizeof(ulong))
            {
                var word = BinaryPrimitives.ReadUInt64BigEndian(mac[offset..]);
                if (word <= acceptMax)
                {
                    return (long)(word % d);
                }
            }
        }
    }

    public static bool Succeeds(RoundSeeds seeds, int checkpoint, Probability probability) =>
        Draw(seeds, checkpoint, probability.Denominator) < probability.Numerator;

    [GeneratedRegex("^[A-Za-z0-9_-]{1,64}$")]
    private static partial Regex ClientSeedPattern();
}

/// <summary>Outcome source for one round, fully determined by its committed seeds.</summary>
public sealed class ProvablyFairOutcomeSource(RoundSeeds seeds) : IOutcomeSource
{
    public RoundSeeds Seeds { get; } = seeds;

    public bool Succeeds(int checkpoint, Probability probability) => ProvablyFair.Succeeds(Seeds, checkpoint, probability);
}

/// <summary>Production provider: every round draws from its own committed seeds.</summary>
public sealed class ProvablyFairOutcomes : IRoundOutcomeProvider
{
    public IOutcomeSource ForRound(RoundSeeds seeds) => new ProvablyFairOutcomeSource(seeds);
}
