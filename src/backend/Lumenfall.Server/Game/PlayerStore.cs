using System.Collections.Concurrent;
using Lumenfall.Engine;
using Lumenfall.Server.Contracts;

namespace Lumenfall.Server.Game;

public sealed class RoundRecord(Round round, long number, DateTimeOffset startedAt, RoundSeeds? seeds)
{
    public Round Round { get; } = round;

    public long Number { get; } = number;

    public DateTimeOffset StartedAt { get; } = startedAt;

    /// <summary>Committed seeds of the round; null only for rounds stored before provably fair existed.</summary>
    public RoundSeeds? Seeds { get; } = seeds;

    public DateTimeOffset LastActionAt { get; set; } = startedAt;

    public DateTimeOffset? EndedAt { get; set; }
}

public sealed record HistoryEntry(
    long RoundNumber,
    long BetCents,
    int MultiplierHundredths,
    long PayoutCents,
    RoundStatus Status,
    RoundEndReason? EndReason,
    DateTimeOffset EndedAt);

/// <summary>Outcome of a processed action, cached so a retried actionId is never applied twice.</summary>
public sealed record ActionResult(bool Accepted, GameErrorDto? Error, PassageResultDto? Passage);

public sealed record ProcessedAction(Guid ActionId, ActionResult Result, DateTimeOffset ProcessedAt);

/// <summary>
/// Mutable per-player state. All access must happen while holding <see cref="Sync"/>.
/// </summary>
public sealed class PlayerState(Guid playerId, long startingBalanceCents)
{
    public Guid PlayerId { get; } = playerId;

    public Lock Sync { get; } = new();

    /// <summary>Set when the store dropped this instance; holders must reload the player.</summary>
    public bool IsEvicted { get; set; }

    public long BalanceCents { get; set; } = startingBalanceCents;

    /// <summary>Player-chosen input to every future round; changing it only affects rounds not yet started.</summary>
    public string ClientSeed { get; set; } = ProvablyFair.NewClientSeed();

    /// <summary>Secret seed for the next round. Only its hash is ever sent before that round has ended.</summary>
    public string NextServerSeed { get; set; } = ProvablyFair.NewServerSeed();

    public RoundRecord? ActiveRound { get; set; }

    public RoundRecord? LastRound { get; set; }

    public LinkedList<HistoryEntry> History { get; } = new();

    public Dictionary<Guid, ActionResult> ProcessedActions { get; } = [];

    public Queue<Guid> ProcessedActionOrder { get; } = new();
}

/// <summary>
/// Owns player state. <see cref="GameService"/> mutates a <see cref="PlayerState"/> under its lock and then
/// calls <see cref="Save"/>; the store must persist the change atomically or throw.
/// </summary>
public interface IPlayerStore
{
    PlayerState GetOrCreate(Guid playerId);

    /// <param name="round">The round touched by the change, if any.</param>
    /// <param name="action">The processed action to remember for idempotency, if any.</param>
    void Save(PlayerState player, RoundRecord? round, ProcessedAction? action);

    /// <summary>Drops the cached state so the next access reloads it (used after a failed save).</summary>
    void Evict(PlayerState player);

    /// <summary>Highest round number ever issued, so numbering continues after a restart.</summary>
    long GetLastRoundNumber();

    IReadOnlyList<Guid> FindPlayersWithActiveRoundIdleSince(DateTimeOffset cutoff);
}

/// <summary>Volatile store for tests and quick experiments. State is lost on restart.</summary>
public sealed class InMemoryPlayerStore(GameServiceOptions options) : IPlayerStore
{
    private readonly ConcurrentDictionary<Guid, PlayerState> _players = new();

    public PlayerState GetOrCreate(Guid playerId) =>
        _players.GetOrAdd(playerId, id => new PlayerState(id, options.StartingBalanceCents));

    public void Save(PlayerState player, RoundRecord? round, ProcessedAction? action)
    {
    }

    public void Evict(PlayerState player)
    {
        player.IsEvicted = true;
        _players.TryRemove(new KeyValuePair<Guid, PlayerState>(player.PlayerId, player));
    }

    public long GetLastRoundNumber() => 0;

    public IReadOnlyList<Guid> FindPlayersWithActiveRoundIdleSince(DateTimeOffset cutoff) =>
        _players.Values
            .Where(player =>
            {
                lock (player.Sync)
                {
                    return player.ActiveRound is { } active && active.LastActionAt <= cutoff;
                }
            })
            .Select(player => player.PlayerId)
            .ToList();
}
