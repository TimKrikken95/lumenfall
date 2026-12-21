using System.Text.Json;
using System.Text.Json.Serialization;
using Lumenfall.Engine;
using Lumenfall.Server.Game;
using Lumenfall.Server.Hubs;
using Lumenfall.Server.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

const string FrontendCorsPolicy = "frontend";
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:5173"];
var gameOptions = builder.Configuration.GetSection("Game").Get<GameServiceOptions>() ?? new GameServiceOptions();
var useSqlite = !string.Equals(builder.Configuration["Persistence:Provider"], "InMemory", StringComparison.OrdinalIgnoreCase);
var sqliteConnectionString = builder.Configuration.GetConnectionString("Lumenfall") ?? "Data Source=lumenfall.db";
// WAL needs shared memory, which network file systems (such as Azure App Service's /home) do not support.
var journalMode = builder.Configuration["Persistence:JournalMode"] ?? "WAL";

builder.Services.AddSingleton(GameRules.Default);
builder.Services.AddSingleton(gameOptions);
builder.Services.AddSingleton<IRoundOutcomeProvider, ProvablyFairOutcomes>();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton<GameService>();
builder.Services.AddHostedService<AbandonedRoundSweeper>();

if (useSqlite)
{
    builder.Services.AddDbContextFactory<LumenfallDbContext>(options => options.UseSqlite(sqliteConnectionString));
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
    var journalPragma = journalMode.ToUpperInvariant() switch
    {
        "WAL" => "PRAGMA journal_mode=WAL;",
        "DELETE" => "PRAGMA journal_mode=DELETE;",
        "TRUNCATE" => "PRAGMA journal_mode=TRUNCATE;",
        _ => throw new InvalidOperationException($"Unsupported Persistence:JournalMode '{journalMode}'."),
    };

    var dataDirectory = Path.GetDirectoryName(Path.GetFullPath(new SqliteConnectionStringBuilder(sqliteConnectionString).DataSource));
    if (!string.IsNullOrEmpty(dataDirectory)) Directory.CreateDirectory(dataDirectory);

    using var db = app.Services.GetRequiredService<IDbContextFactory<LumenfallDbContext>>().CreateDbContext();
    db.Database.Migrate();
    db.Database.ExecuteSqlRaw(journalPragma);
}

app.UseCors(FrontendCorsPolicy);
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.MapHub<GameHub>(GameHub.Path);

// In a deployment the built frontend is copied into wwwroot, so one host serves both game and API.
if (app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists)
{
    app.UseDefaultFiles();
    app.UseStaticFiles();
    app.MapFallbackToFile("index.html");
}

app.Run();

public partial class Program;
