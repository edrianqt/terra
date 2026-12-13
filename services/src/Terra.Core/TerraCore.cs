using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http.Resilience;
using Microsoft.Extensions.Options;
using Npgsql;
using Polly;
using Terra.Core.Domain;
using Terra.Core.Ingestion;
using Terra.Core.Persistence;

namespace Terra.Core;

public static class TerraCore
{
    /// <summary>Registers the data source, EF context, store/queries, ingestion (HTTP resilience, scheduler) and retention.</summary>
    public static IServiceCollection AddTerraCore(this IServiceCollection services, IConfiguration config)
    {
        var cs = config.GetConnectionString("Terra") ?? throw new InvalidOperationException("ConnectionStrings:Terra is not set");
        services.Configure<IngestionOptions>(config.GetSection("Ingestion"));
        services.Configure<RetentionOptions>(config.GetSection("Retention"));
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton(_ =>
        {
            var b = new NpgsqlDataSourceBuilder(cs);
            b.UseNetTopologySuite();
            return b.Build();
        });
        services.AddDbContextFactory<TerraDb>((sp, o) => o
            .UseNpgsql(sp.GetRequiredService<NpgsqlDataSource>(), n => n.UseNetTopologySuite())
            .UseSnakeCaseNamingConvention());
        services.AddSingleton<EventStore>();
        services.AddSingleton<EventQueries>();
        services.AddSingleton<ProviderStatusService>();
        services.AddSingleton<RetentionService>();
        services.AddScoped<IngestionService>();
        services.AddSingleton<IEventNotifier, NullNotifier>();
        foreach (var f in Feeds.Default) services.AddSingleton(f);

        services.AddTransient<AttemptCountingHandler>();
        var client = services.AddHttpClient(IngestionService.HttpClientName, c => c.Timeout = Timeout.InfiniteTimeSpan);
        client.AddResilienceHandler("providers", (b, ctx) =>
            {
                var o = ctx.ServiceProvider.GetRequiredService<IOptions<IngestionOptions>>().Value;
                b.AddTimeout(o.TotalTimeout);
                b.AddRetry(new HttpRetryStrategyOptions
                {
                    MaxRetryAttempts = o.MaxRetries,
                    BackoffType = DelayBackoffType.Exponential,
                    UseJitter = true,
                    Delay = o.RetryBaseDelay,
                    ShouldRetryAfterHeader = true, // honour 429/503 Retry-After
                });
                b.AddTimeout(o.AttemptTimeout);
            });
        client.AddHttpMessageHandler<AttemptCountingHandler>(); // inside the retry handler: counts every attempt

        services.AddHostedService<IngestionScheduler>();
        services.AddHostedService<RetentionScheduler>();
        return services;
    }

    /// <summary>Applies pending EF migrations (idempotent).</summary>
    public static async Task MigrateAsync(IServiceProvider sp, CancellationToken ct = default)
    {
        await using var db = await sp.GetRequiredService<IDbContextFactory<TerraDb>>().CreateDbContextAsync(ct);
        await db.Database.MigrateAsync(ct);
        // Npgsql caches type info per data source; reload so PostGIS types created by the migration are known.
        await using var conn = await sp.GetRequiredService<NpgsqlDataSource>().OpenConnectionAsync(ct);
        await conn.ReloadTypesAsync(ct);
    }
}

/// <summary>Freshness per provider for the §08 envelope, from ingestion_runs.</summary>
public sealed class ProviderStatusService(IDbContextFactory<TerraDb> dbf, TimeProvider clock)
{
    /// <summary>Primary feed per provider and how old its last success may be before data is "stale".</summary>
    public static readonly IReadOnlyDictionary<string, (string Feed, TimeSpan MaxAge)> Primary = new Dictionary<string, (string, TimeSpan)>
    {
        ["usgs"] = ("usgs:all_day", TimeSpan.FromMinutes(5)),
        ["eonet"] = ("eonet:open", TimeSpan.FromMinutes(45)),
    };

    public async Task<IReadOnlyList<ProviderStatus>> GetAsync(IEnumerable<string> providers, IReadOnlyDictionary<string, int> counts, CancellationToken ct = default)
    {
        await using var db = await dbf.CreateDbContextAsync(ct);
        var now = clock.GetUtcNow();
        var list = new List<ProviderStatus>();
        foreach (var p in providers)
        {
            var (feed, maxAge) = Primary[p];
            var latest = await db.IngestionRuns.AsNoTracking().Where(r => r.Feed == feed && r.Status != "running").OrderByDescending(r => r.StartedAt).ThenByDescending(r => r.Id).FirstOrDefaultAsync(ct);
            var lastOk = latest?.Status == "succeeded"
                ? latest
                : await db.IngestionRuns.AsNoTracking().Where(r => r.Feed == feed && r.Status == "succeeded").OrderByDescending(r => r.StartedAt).ThenByDescending(r => r.Id).FirstOrDefaultAsync(ct);
            var fetchedAt = lastOk?.FinishedAt;
            var stale = fetchedAt is null || now - fetchedAt.Value > maxAge;
            var ok = latest?.Status == "succeeded";
            var error = ok ? null : latest?.Error ?? "no successful ingestion yet";
            list.Add(new ProviderStatus(p, ok, counts.GetValueOrDefault(p), fetchedAt, lastOk?.SourceUpdatedAt ?? fetchedAt, stale, error));
        }
        return list;
    }

    public async Task<int> LastRejectedAsync(string provider, CancellationToken ct = default)
    {
        await using var db = await dbf.CreateDbContextAsync(ct);
        var feed = Primary[provider].Feed;
        return await db.IngestionRuns.AsNoTracking().Where(r => r.Feed == feed && r.Status == "succeeded").OrderByDescending(r => r.Id).Select(r => r.Rejected).FirstOrDefaultAsync(ct);
    }
}
