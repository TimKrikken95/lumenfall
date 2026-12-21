using Lumenfall.Engine;
using Lumenfall.Server.Contracts;
using Lumenfall.Server.Game;
using Microsoft.Data.Sqlite;

namespace Lumenfall.Server.Tests;

public sealed class SqlitePersistenceTests : IDisposable
{
    private readonly TempDatabase _database = new();
    private readonly ControlledOutcomeSource _outcomes = new();
    private readonly ManualTimeProvider _time = new(new DateTimeOffset(2026, 12, 19, 12, 0, 0, TimeSpan.Zero));
    private readonly GameServiceOptions _options = new() { StartingBalanceCents = 10_000 };
    private readonly Guid _player = Guid.NewGuid();

    public void Dispose() => _database.Dispose();

    [Fact]
    public void Seeds_survive_a_restart()
    {
        var before = _database.StartServer(_options, _outcomes, _time);
        before.SetClientSeed(_player, new SetClientSeedRequest(Guid.NewGuid(), "persisted-seed"));
        var started = before.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1_000)).Snapshot;

        var after = _database.StartServer(_options, _outcomes, _time);
        var restored = after.GetSnapshot(_player);
        after.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), started.Round!.RoundId, 0, PathId.Safe));

        Assert.Equal(started.Fairness, restored.Fairness);
        Assert.Equal(started.Round.Seeds, restored.Round!.Seeds);
        Assert.Equal(started.Round.Seeds!.ServerSeedHash, _outcomes.SeedsUsed.Last().ServerSeedHash);
        Assert.Equal("persisted-seed", _outcomes.SeedsUsed.Last().ClientSeed);
    }

    [Fact]
    public void An_active_round_survives_a_restart_and_can_be_finished()
    {
        var before = _database.StartServer(_options, _outcomes, _time);
        var round = before.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1_000)).Snapshot.Round!;
        before.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Balanced));

        var after = _database.StartServer(_options, _outcomes, _time);
        var restored = after.GetSnapshot(_player);
        var cashOut = after.CashOut(_player, new CashOutRequest(Guid.NewGuid(), round.RoundId, 1));

        Assert.Equal(9_000, restored.BalanceCents);
        Assert.Equal(RoundStatus.Active, restored.Round!.Status);
        Assert.Equal(135, restored.Round.MultiplierHundredths);
        Assert.Single(restored.Round.Steps);
        Assert.True(cashOut.Accepted);
        Assert.Equal(9_000 + 1_350, cashOut.Snapshot.BalanceCents);
    }

    [Fact]
    public void Retried_actions_are_still_idempotent_after_a_restart()
    {
        var before = _database.StartServer(_options, _outcomes, _time);
        var round = before.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1_000)).Snapshot.Round!;
        before.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        var cashOut = new CashOutRequest(Guid.NewGuid(), round.RoundId, 1);
        before.CashOut(_player, cashOut);

        var retry = _database.StartServer(_options, _outcomes, _time).CashOut(_player, cashOut);

        Assert.True(retry.Accepted);
        Assert.Equal(9_000 + 1_100, retry.Snapshot.BalanceCents);
        Assert.Equal(RoundEndReason.PlayerCashOut, retry.Snapshot.Round!.EndReason);
    }

    [Fact]
    public void History_and_round_numbers_continue_after_a_restart()
    {
        var before = _database.StartServer(_options, _outcomes, _time);
        var first = PlayLosingRound(before);

        var after = _database.StartServer(_options, _outcomes, _time);
        var second = PlayLosingRound(after);

        Assert.Equal(first.Round!.RoundNumber + 1, second.Round!.RoundNumber);
        Assert.Equal([second.Round.RoundNumber, first.Round.RoundNumber], second.History.Select(h => h.RoundNumber));
        Assert.Equal(10_000 - 200, second.BalanceCents);
    }

    [Fact]
    public void Abandoned_rounds_are_settled_from_the_database_after_a_restart()
    {
        var before = _database.StartServer(_options, _outcomes, _time);
        var round = before.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1_000)).Snapshot.Round!;
        before.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Risky));
        _time.Advance(_options.AbandonedRoundTimeout + TimeSpan.FromSeconds(1));

        var settled = Assert.Single(_database.StartServer(_options, _outcomes, _time).SettleAbandonedRounds());

        Assert.Equal(_player, settled.PlayerId);
        Assert.Equal(RoundEndReason.AutoCashOut, settled.Snapshot.Round!.EndReason);
        Assert.Equal(9_000 + 2_000, settled.Snapshot.BalanceCents);
        var reloaded = _database.StartServer(_options, _outcomes, _time).GetSnapshot(_player);
        Assert.Equal(9_000 + 2_000, reloaded.BalanceCents);
        Assert.Equal(RoundStatus.CashedOut, reloaded.Round!.Status);
    }

    [Fact]
    public void The_database_rejects_a_second_active_round_for_a_player()
    {
        var first = _database.StartServer(_options, _outcomes, _time);
        var second = _database.StartServer(_options, _outcomes, _time);
        second.GetSnapshot(_player);
        first.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 100));

        // "second" still holds a stale cache without the active round; the unique index stops the double round.
        Assert.Throws<Microsoft.EntityFrameworkCore.DbUpdateException>(() =>
            second.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 100)));
        var reloaded = second.GetSnapshot(_player);
        Assert.Equal(9_900, reloaded.BalanceCents);
        Assert.Equal(RoundStatus.Active, reloaded.Round!.Status);
    }

    [Fact]
    public void Only_the_configured_number_of_processed_actions_is_kept()
    {
        var options = _options with { IdempotencyCacheSize = 3 };
        var service = _database.StartServer(options, _outcomes, _time);
        for (var i = 0; i < 5; i++)
        {
            service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1));
        }

        using var db = _database.CreateFactory().CreateDbContext();
        Assert.Equal(3, db.ProcessedActions.Count());
        SqliteConnection.ClearAllPools();
    }

    private GameSnapshotDto PlayLosingRound(GameService service)
    {
        var round = service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 100)).Snapshot.Round!;
        _outcomes.NextResult = false;
        var lost = service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        _outcomes.NextResult = true;
        return lost.Snapshot;
    }
}
