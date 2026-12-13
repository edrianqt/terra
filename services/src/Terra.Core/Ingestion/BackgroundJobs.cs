using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using Terra.Core.Persistence;

namespace Terra.Core.Ingestion;

/// <summary>Runs every feed on its own interval. A failed run is recorded and retried at the next tick (the HTTP pipeline
/// already retried transient errors); feeds never block each other.</summary>
public sealed class IngestionScheduler(IServiceProvider services, IOptions<IngestionOptions> options, ILogger<IngestionScheduler> log, IEnumerable<FeedSpec> feeds)
    : BackgroundService
{
    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
        {
            log.LogInformation("Ingestion disabled by configuration");
            return Task.CompletedTask;
        }
        return Task.WhenAll(feeds.Select((f, i) => LoopAsync(f, TimeSpan.FromSeconds(2 * i), stoppingToken)));
    }

    private async Task LoopAsync(FeedSpec feed, TimeSpan initialDelay, CancellationToken ct)
    {
        try
        {
            await Task.Delay(initialDelay, ct);
            using var timer = new PeriodicTimer(feed.Interval);
            do
            {
                try
                {
                    await using var scope = services.CreateAsyncScope();
                    await scope.ServiceProvider.GetRequiredService<IngestionService>().RunAsync(feed, ct);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    log.LogError(ex, "Ingestion loop for {Feed} crashed; continuing", feed.Name); // e.g. database unreachable
                }
            } while (await timer.WaitForNextTickAsync(ct));
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
        }
    }
}

public sealed class RetentionOptions
{
    public bool Enabled { get; set; } = true;
    public TimeSpan Interval { get; set; } = TimeSpan.FromHours(6);
    /// <summary>Earthquakes older than this (by origin time) are deleted.</summary>
    public TimeSpan EarthquakeAge { get; set; } = TimeSpan.FromDays(90);
    /// <summary>EONET events whose end (validTo, or last time seen in a feed) is older than this are deleted.</summary>
    public TimeSpan EonetAge { get; set; } = TimeSpan.FromDays(365);
    public TimeSpan RunHistoryAge { get; set; } = TimeSpan.FromDays(30);
    public int BatchSize { get; set; } = 5_000;
}

public sealed record RetentionResult(int Earthquakes, int EonetEvents, int Runs);

public sealed class RetentionService(NpgsqlDataSource db, TimeProvider clock, IOptions<RetentionOptions> options)
{
    public async Task<RetentionResult> RunAsync(CancellationToken ct = default)
    {
        var o = options.Value;
        var now = clock.GetUtcNow();
        var quakes = await DeleteInBatches("DELETE FROM events WHERE id IN (SELECT id FROM events WHERE provider = 'usgs' AND observed_at < @cut AND last_seen_at < @cut LIMIT @n)", now - o.EarthquakeAge, ct);
        var eonet = await DeleteInBatches("DELETE FROM events WHERE id IN (SELECT id FROM events WHERE provider = 'eonet' AND COALESCE(valid_to, last_seen_at) < @cut LIMIT @n)", now - o.EonetAge, ct);
        var runs = await DeleteInBatches("DELETE FROM ingestion_runs WHERE id IN (SELECT id FROM ingestion_runs WHERE started_at < @cut AND status <> 'running' LIMIT @n)", now - o.RunHistoryAge, ct);
        return new RetentionResult(quakes, eonet, runs);
    }

    private async Task<int> DeleteInBatches(string sql, DateTimeOffset cut, CancellationToken ct)
    {
        var total = 0;
        while (true)
        {
            await using var cmd = db.CreateCommand(sql);
            cmd.Parameters.AddWithValue("cut", cut);
            cmd.Parameters.AddWithValue("n", options.Value.BatchSize);
            var n = await cmd.ExecuteNonQueryAsync(ct);
            total += n;
            if (n < options.Value.BatchSize) return total;
        }
    }
}

public sealed class RetentionScheduler(RetentionService retention, IOptions<RetentionOptions> options, ILogger<RetentionScheduler> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (!options.Value.Enabled) return;
        using var timer = new PeriodicTimer(options.Value.Interval);
        try
        {
            do
            {
                try
                {
                    var r = await retention.RunAsync(ct);
                    log.LogInformation("Retention removed {Quakes} earthquakes, {Eonet} EONET events, {Runs} run records", r.Earthquakes, r.EonetEvents, r.Runs);
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    log.LogError(ex, "Retention failed");
                }
            } while (await timer.WaitForNextTickAsync(ct));
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
        }
    }
}
