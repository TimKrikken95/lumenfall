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

    private RoundDto Start(long betCents) =>
        _service.StartRound(_player, new StartRoundRequest(Guid.NewGuid(), betCents)).Snapshot.Round!;
}
