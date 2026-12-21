using Lumenfall.Server.Hubs;
using Microsoft.AspNetCore.SignalR;

namespace Lumenfall.Server.Game;

/// <summary>Periodically settles abandoned rounds and pushes the new snapshot to any connected client of that player.</summary>
public sealed class AbandonedRoundSweeper(
    GameService game,
    GameServiceOptions options,
    IHubContext<GameHub> hub,
    TimeProvider time,
    ILogger<AbandonedRoundSweeper> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(options.AbandonedRoundSweepInterval, time);
        do
        {
            try
            {
                foreach (var settled in game.SettleAbandonedRounds())
                {
                    logger.LogInformation("Settled abandoned round for player {PlayerId}.", settled.PlayerId);
                    await hub.Clients.Group(GameHub.GroupName(settled.PlayerId))
                        .SendAsync(GameHub.SnapshotUpdatedEvent, settled.Snapshot, stoppingToken);
                }
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Abandoned-round sweep failed; retrying on the next tick.");
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
