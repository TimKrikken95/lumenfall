using System.Text.Json;
using System.Text.Json.Serialization;
using Lumenfall.Engine;
using Lumenfall.Server.Game;
using Lumenfall.Server.Hubs;
using Lumenfall.Server.Persistence;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

const string FrontendCorsPolicy = "frontend";
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:5173"];
var gameOptions = builder.Configuration.GetSection("Game").Get<GameServiceOptions>() ?? new GameServiceOptions();
var useSqlite = !string.Equals(builder.Configuration["Persistence:Provider"], "InMemory", StringComparison.OrdinalIgnoreCase);

builder.Services.AddSingleton(GameRules.Default);
builder.Services.AddSingleton(gameOptions);
builder.Services.AddSingleton<IRoundOutcomeProvider, ProvablyFairOutcomes>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<GameService>();
builder.Services.AddHostedService<AbandonedRoundSweeper>();

if (useSqlite)
{
    var connectionString = builder.Configuration.GetConnectionString("Lumenfall") ?? "Data Source=lumenfall.db";
    builder.Services.AddDbContextFactory<LumenfallDbContext>(options => options.UseSqlite(connectionString));
    builder.Services.AddSingleton<IPlayerStore, SqlitePlayerStore>();
}
else
{
    builder.Services.AddSingleton<IPlayerStore, InMemoryPlayerStore>();
}

builder.Services
    .AddSignalR()
    .AddJsonProtocol(options =>
        options.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));

builder.Services.AddCors(options =>
    options.AddPolicy(FrontendCorsPolicy, policy =>
        policy.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();

if (useSqlite)
{
    using var db = app.Services.GetRequiredService<IDbContextFactory<LumenfallDbContext>>().CreateDbContext();
    db.Database.Migrate();
    db.Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL;");
}

app.UseCors(FrontendCorsPolicy);
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapHub<GameHub>(GameHub.Path);

app.Run();

public partial class Program;
