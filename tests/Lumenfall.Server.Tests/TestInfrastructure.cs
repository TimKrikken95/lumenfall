using Lumenfall.Engine;
using Lumenfall.Server.Game;
using Lumenfall.Server.Persistence;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;

namespace Lumenfall.Server.Tests;

public sealed class ManualTimeProvider(DateTimeOffset start) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = start;

    public override DateTimeOffset GetUtcNow() => Now;

    public void Advance(TimeSpan by) => Now += by;
}

/// <summary>A migrated SQLite file in the temp folder, deleted on dispose.</summary>
public sealed class TempDatabase : IDisposable
{
    public TempDatabase()
    {
        Path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"lumenfall-test-{Guid.NewGuid():N}.db");
        using var db = CreateFactory().CreateDbContext();
        db.Database.Migrate();
    }

    public string Path { get; }

    public string ConnectionString => $"Data Source={Path}";

    public IDbContextFactory<LumenfallDbContext> CreateFactory() =>
        new PooledDbContextFactory<LumenfallDbContext>(
            new DbContextOptionsBuilder<LumenfallDbContext>().UseSqlite(ConnectionString).Options);

    /// <summary>Builds a fresh store and service on the same file, as a server restart would.</summary>
    public GameService StartServer(GameServiceOptions options, IRoundOutcomeProvider outcomes, TimeProvider time) =>
        new(
            GameRules.Default,
            outcomes,
            new SqlitePlayerStore(CreateFactory(), GameRules.Default, options, time, NullLogger<SqlitePlayerStore>.Instance),
            options,
            time);

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        foreach (var suffix in new[] { string.Empty, "-wal", "-shm" })
        {
            File.Delete(Path + suffix);
        }
    }
}
