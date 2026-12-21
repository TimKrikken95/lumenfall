using Lumenfall.Engine;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace Lumenfall.Server.Persistence;

public sealed class PlayerEntity
{
    public Guid Id { get; set; }

    public long BalanceCents { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public string? ClientSeed { get; set; }

    /// <summary>Secret until the round that uses it has ended; never exposed through the API.</summary>
    public string? NextServerSeed { get; set; }
}

public sealed class RoundEntity
{
    public Guid Id { get; set; }

    public long Number { get; set; }

    public Guid PlayerId { get; set; }

    public long BetCents { get; set; }

    public RoundStatus Status { get; set; }

    public RoundEndReason? EndReason { get; set; }

    public int Checkpoint { get; set; }

    public int MultiplierHundredths { get; set; }

    public long PayoutCents { get; set; }

    public DateTimeOffset StartedAt { get; set; }

    public DateTimeOffset LastActionAt { get; set; }

    public DateTimeOffset? EndedAt { get; set; }

    /// <summary>Null for rounds stored before provably fair outcomes were introduced.</summary>
    public string? ServerSeed { get; set; }

    public string? ClientSeed { get; set; }

    public List<RoundStepEntity> Steps { get; set; } = [];
}

/// <summary>One resolved passage. Together with the bet and end reason it is enough to replay the round.</summary>
public sealed class RoundStepEntity
{
    public Guid RoundId { get; set; }

    public int Checkpoint { get; set; }

    public PathId Path { get; set; }

    public bool Success { get; set; }

    public int MultiplierHundredths { get; set; }
}

/// <summary>Idempotency record: the stored result is returned verbatim when an actionId is retried.</summary>
public sealed class ProcessedActionEntity
{
    public long Sequence { get; set; }

    public Guid PlayerId { get; set; }

    public Guid ActionId { get; set; }

    public bool Accepted { get; set; }

    public GameErrorCode? ErrorCode { get; set; }

    public string? ErrorMessage { get; set; }

    public int? PassageFromCheckpoint { get; set; }

    public PathId? PassagePath { get; set; }

    public bool? PassageSuccess { get; set; }

    public int? PassageMultiplierHundredths { get; set; }

    public DateTimeOffset ProcessedAt { get; set; }
}

public sealed class LumenfallDbContext(DbContextOptions<LumenfallDbContext> options) : DbContext(options)
{
    public DbSet<PlayerEntity> Players => Set<PlayerEntity>();

    public DbSet<RoundEntity> Rounds => Set<RoundEntity>();

    public DbSet<RoundStepEntity> RoundSteps => Set<RoundStepEntity>();

    public DbSet<ProcessedActionEntity> ProcessedActions => Set<ProcessedActionEntity>();

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        // SQLite cannot compare DateTimeOffset values natively; all timestamps are UTC, so the binary form orders correctly.
        builder.Properties<DateTimeOffset>().HaveConversion<DateTimeOffsetToBinaryConverter>();
        builder.Properties<RoundStatus>().HaveConversion<string>();
        builder.Properties<RoundEndReason>().HaveConversion<string>();
        builder.Properties<PathId>().HaveConversion<string>();
        builder.Properties<GameErrorCode>().HaveConversion<string>();
    }

    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<PlayerEntity>(player =>
        {
            player.ToTable("Players");
            player.HasKey(p => p.Id);
            player.Property(p => p.ClientSeed).HasMaxLength(64);
            player.Property(p => p.NextServerSeed).HasMaxLength(64);
        });

        model.Entity<RoundEntity>(round =>
        {
            round.ToTable("Rounds");
            round.HasKey(r => r.Id);
            round.Property(r => r.ServerSeed).HasMaxLength(64);
            round.Property(r => r.ClientSeed).HasMaxLength(64);
            round.HasIndex(r => r.Number).IsUnique();
            round.HasIndex(r => new { r.PlayerId, r.Number });
            round.HasIndex(r => new { r.Status, r.LastActionAt });

            // Database-level guarantee of the engine rule "at most one active round per player".
            round.HasIndex(r => r.PlayerId).IsUnique().HasFilter("\"Status\" = 'Active'").HasDatabaseName("IX_Rounds_SingleActivePerPlayer");

            round.HasOne<PlayerEntity>().WithMany().HasForeignKey(r => r.PlayerId).OnDelete(DeleteBehavior.Restrict);
            round.HasMany(r => r.Steps).WithOne().HasForeignKey(s => s.RoundId).OnDelete(DeleteBehavior.Cascade);
        });

        model.Entity<RoundStepEntity>(step =>
        {
            step.ToTable("RoundSteps");
            step.HasKey(s => new { s.RoundId, s.Checkpoint });
        });

        model.Entity<ProcessedActionEntity>(action =>
        {
            action.ToTable("ProcessedActions");
            action.HasKey(a => a.Sequence);
            action.Property(a => a.Sequence).ValueGeneratedOnAdd();
            action.HasIndex(a => new { a.PlayerId, a.ActionId }).IsUnique();
            action.HasOne<PlayerEntity>().WithMany().HasForeignKey(a => a.PlayerId).OnDelete(DeleteBehavior.Cascade);
        });
    }
}

/// <summary>Used by <c>dotnet ef</c> so migrations do not need to start the web host.</summary>
public sealed class LumenfallDbContextDesignTimeFactory : IDesignTimeDbContextFactory<LumenfallDbContext>
{
    public LumenfallDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<LumenfallDbContext>().UseSqlite("Data Source=lumenfall.db").Options);
}
