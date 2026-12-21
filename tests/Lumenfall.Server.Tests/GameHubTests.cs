using System.Text.Json;
using System.Text.Json.Serialization;
using Lumenfall.Engine;
using Lumenfall.Server.Contracts;
using Lumenfall.Server.Hubs;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Lumenfall.Server.Tests;

public sealed class GameHubTests : IClassFixture<GameHubTests.Factory>
{
    private readonly Factory _factory;

    public GameHubTests(Factory factory) => _factory = factory;

    [Fact]
    public async Task Health_endpoint_responds()
    {
        using var client = _factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.EnsureSuccessStatusCode();
    }

    [Fact]
    public async Task Full_round_over_signalr_is_settled_by_the_server()
    {
        await using var connection = await ConnectAsync(Guid.NewGuid());

        var start = await connection.InvokeAsync<ActionResponseDto>("StartRound", new StartRoundRequest(Guid.NewGuid(), 1_000));
        var roundId = start.Snapshot.Round!.RoundId;
        var passage = await connection.InvokeAsync<ActionResponseDto>("ChoosePath", new ChoosePathRequest(Guid.NewGuid(), roundId, 0, PathId.Balanced));
        var cashOut = await connection.InvokeAsync<ActionResponseDto>("CashOut", new CashOutRequest(Guid.NewGuid(), roundId, 1));

        Assert.True(start.Accepted);
        Assert.True(passage.Passage!.Success);
        Assert.Equal(135, passage.Snapshot.Round!.MultiplierHundredths);
        Assert.True(cashOut.Accepted);
        Assert.Equal(100_000 - 1_000 + 1_350, cashOut.Snapshot.BalanceCents);
    }

    [Fact]
    public async Task Other_connections_of_the_same_player_receive_snapshot_updates()
    {
        var player = Guid.NewGuid();
        await using var first = await ConnectAsync(player);
        await using var second = await ConnectAsync(player);
        var received = new TaskCompletionSource<GameSnapshotDto>(TaskCreationOptions.RunContinuationsAsynchronously);
        second.On<GameSnapshotDto>(GameHub.SnapshotUpdatedEvent, snapshot => received.TrySetResult(snapshot));

        await first.InvokeAsync<ActionResponseDto>("StartRound", new StartRoundRequest(Guid.NewGuid(), 500));

        var snapshot = await received.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(100_000 - 500, snapshot.BalanceCents);
    }

    [Fact]
    public async Task Connections_without_a_player_id_are_rejected()
    {
        await using var connection = BuildConnection(null);

        await Assert.ThrowsAnyAsync<Exception>(async () =>
        {
            await connection.StartAsync();
            await connection.InvokeAsync<GameSnapshotDto>("GetSnapshot");
        });
    }

    private async Task<HubConnection> ConnectAsync(Guid playerId)
    {
        var connection = BuildConnection(playerId);
        await connection.StartAsync();
        return connection;
    }

    private HubConnection BuildConnection(Guid? playerId)
    {
        var query = playerId is null ? string.Empty : $"?playerId={playerId}";
        return new HubConnectionBuilder()
            .WithUrl(new Uri(_factory.Server.BaseAddress, GameHub.Path + query), options =>
            {
                options.Transports = HttpTransportType.LongPolling;
                options.HttpMessageHandlerFactory = _ => _factory.Server.CreateHandler();
            })
            .AddJsonProtocol(options =>
                options.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)))
            .Build();
    }

    public sealed class Factory : WebApplicationFactory<Program>
    {
        private readonly TempDatabase _database = new();

        protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
        {
            builder.UseSetting("ConnectionStrings:Lumenfall", _database.ConnectionString);
            builder.ConfigureServices(services =>
                services.Replace(ServiceDescriptor.Singleton<IRoundOutcomeProvider>(new ControlledOutcomeSource())));
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            _database.Dispose();
        }
    }
}
