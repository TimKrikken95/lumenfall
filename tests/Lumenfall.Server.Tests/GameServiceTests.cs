using Lumenfall.Engine;
using Lumenfall.Server.Contracts;
using Lumenfall.Server.Game;

namespace Lumenfall.Server.Tests;

public class GameServiceTests
{
    private readonly ControlledOutcomeSource _outcomes = new();
    private readonly ManualTimeProvider _time = new(new DateTimeOffset(2026, 12, 19, 12, 0, 0, TimeSpan.Zero));
    private readonly GameServiceOptions _options = new() { StartingBalanceCents = 10_000 };
    private readonly GameService _service;
    private readonly Guid _player = Guid.NewGuid();

    public GameServiceTests()
    {
        _service = new GameService(GameRules.Default, _outcomes, new InMemoryPlayerStore(_options), _options, _time);
    }

    [Fact]
    public void Starting_a_round_deducts_the_bet()
    {
        var response = _service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 1_000));

        Assert.True(response.Accepted);
        Assert.Equal(9_000, response.Snapshot.BalanceCents);
        Assert.Equal(RoundStatus.Active, response.Snapshot.Round!.Status);
        Assert.Equal(3, response.Snapshot.Round.PathOptions.Count);
    }

    [Fact]
    public void Cash_out_credits_the_payout_and_records_history()
    {
        var round = Start(1_000);
        _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Risky));

        var response = _service.CashOut(_player, new CashOutRequest(Guid.NewGuid(), round.RoundId, 1));

        Assert.True(response.Accepted);
        Assert.Equal(9_000 + 2_000, response.Snapshot.BalanceCents);
        Assert.Equal(RoundEndReason.PlayerCashOut, response.Snapshot.Round!.EndReason);
        var history = Assert.Single(response.Snapshot.History);
        Assert.Equal(2_000, history.PayoutCents);
    }

    [Fact]
    public void Bets_above_the_balance_are_rejected()
    {
        var response = _service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 20_000));

        Assert.False(response.Accepted);
        Assert.Equal(GameErrorCode.InsufficientBalance, response.Error!.Code);
        Assert.Equal(10_000, response.Snapshot.BalanceCents);
    }

    [Fact]
    public void A_second_round_cannot_start_while_one_is_active()
    {
        Start(100);

        var response = _service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 100));

        Assert.Equal(GameErrorCode.RoundAlreadyActive, response.Error!.Code);
        Assert.Equal(9_900, response.Snapshot.BalanceCents);
    }

    [Fact]
    public void Retrying_an_action_id_never_applies_it_twice()
    {
        var request = new StartRoundRequest(Guid.NewGuid(), 1_000);

        var first = _service.StartRound(_player, request);
        var retry = _service.StartRound(_player, request);

        Assert.True(retry.Accepted);
        Assert.Equal(first.Snapshot.Round!.RoundId, retry.Snapshot.Round!.RoundId);
        Assert.Equal(9_000, retry.Snapshot.BalanceCents);
    }

    [Fact]
    public void Retrying_a_cash_out_does_not_pay_twice()
    {
        var round = Start(1_000);
        _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        var cashOut = new CashOutRequest(Guid.NewGuid(), round.RoundId, 1);

        _service.CashOut(_player, cashOut);
        var retry = _service.CashOut(_player, cashOut);

        Assert.True(retry.Accepted);
        Assert.Equal(9_000 + 1_100, retry.Snapshot.BalanceCents);
    }

    [Fact]
    public void Cash_out_after_a_lost_round_is_rejected()
    {
        var round = Start(1_000);
        _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        _outcomes.NextResult = false;
        var lost = _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 1, PathId.Risky));

        var response = _service.CashOut(_player, new CashOutRequest(Guid.NewGuid(), round.RoundId, 2));

        Assert.False(lost.Passage!.Success);
        Assert.Equal(RoundStatus.Lost, lost.Snapshot.Round!.Status);
        Assert.False(response.Accepted);
        Assert.Equal(GameErrorCode.RoundNotActive, response.Error!.Code);
        Assert.Equal(9_000, response.Snapshot.BalanceCents);
    }

    [Fact]
    public void Actions_for_an_unknown_round_are_rejected()
    {
        Start(100);

        var response = _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), Guid.NewGuid(), 0, PathId.Safe));

        Assert.Equal(GameErrorCode.NoActiveRound, response.Error!.Code);
    }

    [Fact]
    public void Undefined_path_values_are_rejected()
    {
        var round = Start(100);

        var response = _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, (PathId)42));

        Assert.Equal(GameErrorCode.UnknownPath, response.Error!.Code);
        Assert.Equal(0, response.Snapshot.Round!.Checkpoint);
    }

    [Fact]
    public void Idle_rounds_are_kept_until_the_abandonment_timeout()
    {
        Start(1_000);
        _time.Advance(_options.AbandonedRoundTimeout - TimeSpan.FromSeconds(1));

        Assert.Empty(_service.SettleAbandonedRounds());
        Assert.Equal(RoundStatus.Active, _service.GetSnapshot(_player).Round!.Status);
    }

    [Fact]
    public void An_abandoned_round_without_passages_is_voided_and_the_bet_refunded()
    {
        Start(1_000);
        _time.Advance(_options.AbandonedRoundTimeout);

        var settled = Assert.Single(_service.SettleAbandonedRounds());

        Assert.Equal(_player, settled.PlayerId);
        Assert.Equal(10_000, settled.Snapshot.BalanceCents);
        Assert.Equal(RoundStatus.Voided, settled.Snapshot.Round!.Status);
        Assert.Equal(RoundStatus.Voided, Assert.Single(settled.Snapshot.History).Status);
    }

    [Fact]
    public void Each_player_action_resets_the_abandonment_timer()
    {
        var round = Start(1_000);
        _time.Advance(_options.AbandonedRoundTimeout - TimeSpan.FromMinutes(1));
        _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        _time.Advance(TimeSpan.FromMinutes(2));

        Assert.Empty(_service.SettleAbandonedRounds());

        _time.Advance(_options.AbandonedRoundTimeout);
        var settled = Assert.Single(_service.SettleAbandonedRounds());
        Assert.Equal(RoundEndReason.AutoCashOut, settled.Snapshot.Round!.EndReason);
        Assert.Equal(9_000 + 1_100, settled.Snapshot.BalanceCents);
    }

    [Fact]
    public void A_round_uses_the_committed_seed_and_reveals_it_only_after_it_ends()
    {
        var service = new GameService(GameRules.Default, new ProvablyFairOutcomes(), new InMemoryPlayerStore(_options), _options, _time);
        var committed = service.GetSnapshot(_player).Fairness;

        var started = service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), 100)).Snapshot;
        var round = started.Round!;
        Assert.Equal(committed.NextServerSeedHash, round.Seeds!.ServerSeedHash);
        Assert.Equal(committed.ClientSeed, round.Seeds.ClientSeed);
        Assert.Null(round.Seeds.ServerSeed);
        Assert.NotEqual(committed.NextServerSeedHash, started.Fairness.NextServerSeedHash);

        var snapshot = started;
        while (snapshot.Round!.Status == RoundStatus.Active)
        {
            Assert.Null(snapshot.Round.Seeds!.ServerSeed);
            snapshot = service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, snapshot.Round.Checkpoint, PathId.Risky)).Snapshot;
        }

        var revealed = snapshot.Round.Seeds!;
        Assert.Equal(revealed.ServerSeedHash, ProvablyFair.HashServerSeed(revealed.ServerSeed!));

        // Replaying the published algorithm on the revealed seeds reproduces every passage.
        var seeds = new RoundSeeds(revealed.ServerSeed!, revealed.ClientSeed);
        var replay = Round.Start(Guid.NewGuid(), 100, GameRules.Default);
        foreach (var step in snapshot.Round.Steps)
        {
            Assert.Equal(step.Success, replay.ChoosePath(step.Path, step.FromCheckpoint, new ProvablyFairOutcomeSource(seeds)).Success);
        }
    }

    [Fact]
    public void A_new_client_seed_applies_to_the_next_round_only()
    {
        var round = Start(100);

        var response = _service.SetClientSeed(_player, new SetClientSeedRequest(Guid.NewGuid(), "my-own-seed"));

        Assert.True(response.Accepted);
        Assert.Equal("my-own-seed", response.Snapshot.Fairness.ClientSeed);
        Assert.NotEqual("my-own-seed", response.Snapshot.Round!.Seeds!.ClientSeed);

        _outcomes.NextResult = false;
        _service.ChoosePath(_player, new ChoosePathRequest(Guid.NewGuid(), round.RoundId, 0, PathId.Safe));
        Assert.Equal("my-own-seed", Start(100).Seeds!.ClientSeed);
    }

    [Theory]
    [InlineData("")]
    [InlineData("no spaces")]
    [InlineData("this-client-seed-is-much-too-long-to-be-accepted-by-the-server-12345")]
    public void Invalid_client_seeds_are_rejected(string clientSeed)
    {
        var before = _service.GetSnapshot(_player).Fairness.ClientSeed;

        var response = _service.SetClientSeed(_player, new SetClientSeedRequest(Guid.NewGuid(), clientSeed));

        Assert.Equal(GameErrorCode.InvalidClientSeed, response.Error!.Code);
        Assert.Equal(before, response.Snapshot.Fairness.ClientSeed);
    }

    private RoundDto Start(long betCents) =>
        _service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), betCents)).Snapshot.Round!;
}
