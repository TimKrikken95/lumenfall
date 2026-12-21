using Lumenfall.Server.Contracts;
using Lumenfall.Server.Game;
using Microsoft.AspNetCore.SignalR;

namespace Lumenfall.Server.Hubs;

/// <summary>
/// Thin realtime transport. All rules live in <see cref="GameService"/> and the engine.
/// Prototype identity: the client supplies a playerId (GUID) in the query string.
/// </summary>
public sealed class GameHub(GameService game) : Hub
{
    public const string Path = "/hubs/game";
    public const string SnapshotUpdatedEvent = "SnapshotUpdated";

    public override async Task OnConnectedAsync()
    {
        if (!TryGetPlayerId(out var playerId))
        {
            Context.Abort();
            return;
        }

        await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(playerId));
        await base.OnConnectedAsync();
    }

    public GameSnapshotDto GetSnapshot() => game.GetSnapshot(RequirePlayerId());

    public Task<ActionResponseDto> StartRound(StartRoundRequest request) =>
        Publish(game.StartRound(RequirePlayerId(), request));

    public Task<ActionResponseDto> ChoosePath(ChoosePathRequest request) =>
        Publish(game.ChoosePath(RequirePlayerId(), request));

    public Task<ActionResponseDto> CashOut(CashOutRequest request) =>
        Publish(game.CashOut(RequirePlayerId(), request));

    public Task<ActionResponseDto> SetClientSeed(SetClientSeedRequest request) =>
        Publish(game.SetClientSeed(RequirePlayerId(), request));

    private async Task<ActionResponseDto> Publish(ActionResponseDto response)
    {
        if (response.Accepted)
        {
            // Keeps other tabs/devices of the same player in sync.
            await Clients.OthersInGroup(GroupName(RequirePlayerId())).SendAsync(SnapshotUpdatedEvent, response.Snapshot);
        }

        return response;
    }

    private Guid RequirePlayerId() =>
        TryGetPlayerId(out var playerId) ? playerId : throw new HubException("A valid playerId is required.");

    private bool TryGetPlayerId(out Guid playerId)
    {
        var raw = Context.GetHttpContext()?.Request.Query["playerId"].ToString();
        return Guid.TryParse(raw, out playerId) && playerId != Guid.Empty;
    }

    public static string GroupName(Guid playerId) => $"player:{playerId:N}";
}
