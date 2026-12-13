using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using NetTopologySuite.Geometries;

namespace Terra.Core.Persistence;

/// <summary>Schema from Build Guide §08 "Persistence". EF Core owns the schema (migrations); hot paths
/// (bulk upsert, filtered listing) use SQL directly through the same NpgsqlDataSource.</summary>
public sealed class TerraDb(DbContextOptions<TerraDb> options) : DbContext(options)
{
    public DbSet<EventRow> Events => Set<EventRow>();
    public DbSet<ObservationRow> Observations => Set<ObservationRow>();
    public DbSet<IngestionRun> IngestionRuns => Set<IngestionRun>();
    public DbSet<LayerCatalogEntry> LayerCatalog => Set<LayerCatalogEntry>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.HasPostgresExtension("postgis");

        b.Entity<EventRow>(e =>
        {
            e.ToTable("events");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasMaxLength(96);
            e.Property(x => x.Provider).HasMaxLength(16);
            e.Property(x => x.ProviderId).HasMaxLength(80);
            e.Property(x => x.Category).HasMaxLength(24);
            e.Property(x => x.Geometry).HasColumnType("geometry(Geometry,4326)");
            e.Property(x => x.Anchor).HasColumnType("geometry(Point,4326)");
            e.Property(x => x.Sources).HasColumnType("jsonb");
            e.Property(x => x.RawMetadata).HasColumnType("jsonb");
            e.Property(x => x.ContentHash).HasMaxLength(64);
            e.Property(x => x.Revision).HasDefaultValue(1);
            e.HasIndex(x => new { x.Provider, x.ProviderId }).IsUnique();
            e.HasIndex(x => x.Geometry).HasMethod("gist");
            e.HasIndex(x => x.Anchor).HasMethod("gist");
            e.HasIndex(x => x.ObservedAt);
            e.HasIndex(x => new { x.Category, x.ObservedAt });
            e.HasIndex(x => x.LastSeenAt);
            e.ToTable(t => t.HasCheckConstraint("ck_events_id", "id = provider || ':' || provider_id"));
        });

        b.Entity<ObservationRow>(e =>
        {
            e.ToTable("event_observations");
            e.HasKey(x => x.Id);
            e.Property(x => x.EventId).HasMaxLength(96);
            e.Property(x => x.Geometry).HasColumnType("geometry(Geometry,4326)");
            e.Property(x => x.Attributes).HasColumnType("jsonb");
            e.Property(x => x.ObservationKey).HasMaxLength(64);
            e.HasOne<EventRow>().WithMany().HasForeignKey(x => x.EventId).OnDelete(DeleteBehavior.Cascade);
            e.HasIndex(x => new { x.EventId, x.ObservationKey }).IsUnique();
            e.HasIndex(x => new { x.EventId, x.ObservedAt });
            e.HasIndex(x => x.Geometry).HasMethod("gist");
        });

        b.Entity<IngestionRun>(e =>
        {
            e.ToTable("ingestion_runs");
            e.HasKey(x => x.Id);
            e.Property(x => x.Provider).HasMaxLength(16);
            e.Property(x => x.Status).HasMaxLength(16);
            e.Property(x => x.Feed).HasMaxLength(64);
            e.HasIndex(x => new { x.Provider, x.StartedAt });
        });

        b.Entity<LayerCatalogEntry>(e =>
        {
            e.ToTable("layer_catalog");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasMaxLength(32);
            e.HasData(LayerCatalogSeed.Entries);
        });
    }
}

public sealed class EventRow
{
    public required string Id { get; set; }
    public required string Provider { get; set; }
    public required string ProviderId { get; set; }
    public required string Category { get; set; }
    public required string Title { get; set; }
    public required Geometry Geometry { get; set; }
    /// <summary>Point used for bbox filtering (point / last line vertex / first polygon vertex), as in the Next.js API.</summary>
    public required Point Anchor { get; set; }
    public DateTimeOffset ObservedAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
    public DateTimeOffset FetchedAt { get; set; }
    public DateTimeOffset? ValidFrom { get; set; }
    public DateTimeOffset? ValidTo { get; set; }
    public double? Magnitude { get; set; }
    public string? Unit { get; set; }
    public double? DepthKm { get; set; }
    public string? SourceUrl { get; set; }
    public string? Quality { get; set; }
    public required string Sources { get; set; }
    public required string RawMetadata { get; set; }
    /// <summary>SHA-256 of every provider-derived field (not fetchedAt): an unchanged replay is a no-op.</summary>
    public required string ContentHash { get; set; }
    public int Revision { get; set; }
    public DateTimeOffset FirstSeenAt { get; set; }
    public DateTimeOffset LastSeenAt { get; set; }
    public DateTimeOffset ChangedAt { get; set; }
}

public sealed class ObservationRow
{
    public long Id { get; set; }
    public required string EventId { get; set; }
    public DateTimeOffset ObservedAt { get; set; }
    public required Geometry Geometry { get; set; }
    public double? Magnitude { get; set; }
    public string? Unit { get; set; }
    public required string Attributes { get; set; }
    /// <summary>SHA-256 of (time, geometry, magnitude, unit, attributes): replays never duplicate an observation.</summary>
    public required string ObservationKey { get; set; }
}

public sealed class IngestionRun
{
    public long Id { get; set; }
    public required string Provider { get; set; }
    public required string Feed { get; set; }
    public required string Status { get; set; } // running | succeeded | failed
    public DateTimeOffset StartedAt { get; set; }
    public DateTimeOffset? FinishedAt { get; set; }
    public DateTimeOffset? SourceUpdatedAt { get; set; }
    public int Attempts { get; set; }
    public int Fetched { get; set; }
    public int Inserted { get; set; }
    public int Updated { get; set; }
    public int Unchanged { get; set; }
    public int Rejected { get; set; }
    public int Excluded { get; set; }
    public int ObservationsAdded { get; set; }
    public string? Error { get; set; }
}

public sealed class LayerCatalogEntry
{
    public required string Id { get; set; }
    public required string Name { get; set; }
    public required string Provider { get; set; }
    public string? Units { get; set; }
    public required string Attribution { get; set; }
    public required string License { get; set; }
    public required string RefreshPolicy { get; set; }
    public required string Coverage { get; set; }
    public required string SourceUrl { get; set; }
    /// <summary>"persisted" (stored in PostGIS by this service) or "streamed" (served directly from the provider).</summary>
    public required string Storage { get; set; }
}

/// <summary>Design-time factory for `dotnet ef migrations` (no database needed to generate).</summary>
public sealed class TerraDbDesignFactory : IDesignTimeDbContextFactory<TerraDb>
{
    public TerraDb CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<TerraDb>()
            .UseNpgsql("Host=localhost;Database=terra;Username=terra;Password=terra", o => o.UseNetTopologySuite())
            .UseSnakeCaseNamingConvention()
            .Options);
}
