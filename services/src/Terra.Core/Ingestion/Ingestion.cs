using System.Diagnostics;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Terra.Core.Domain;
using Terra.Core.Persistence;
using Terra.Core.Providers;

namespace Terra.Core.Ingestion;

/// <summary>One provider feed TERRA ingests on a schedule.</summary>
public sealed record FeedSpec(string Provider, string Name, string Url, TimeSpan Interval, Func<JsonDocument, DateTimeOffset, ParseResult> Parse);

public static class Feeds
{
    public static readonly FeedSpec[] Default =
    [
        new(UsgsAdapter.Provider, "usgs:all_day", UsgsAdapter.DayFeed, TimeSpan.FromSeconds(60), UsgsAdapter.Parse),
        new(UsgsAdapter.Provider, "usgs:all_week", UsgsAdapter.WeekFeed, TimeSpan.FromHours(1), UsgsAdapter.Parse),
        new(UsgsAdapter.Provider, "usgs:2.5_month", UsgsAdapter.MonthFeed, TimeSpan.FromHours(6), UsgsAdapter.Parse),
        new(EonetAdapter.Provider, "eonet:open", EonetAdapter.OpenFeed, TimeSpan.FromMinutes(15), EonetAdapter.Parse),
        new(EonetAdapter.Provider, "eonet:closed", EonetAdapter.ClosedFeed, TimeSpan.FromHours(1), EonetAdapter.Parse),
    ];
}

/// <summary>Receives the ids an ingestion run changed (the API pushes SignalR invalidations and evicts its cache).</summary>
public interface IEventNotifier
{
    Task EventsChangedAsync(string provider, IReadOnlyList<string> ids, CancellationToken ct);
}

public sealed class NullNotifier : IEventNotifier
{
    public Task EventsChangedAsync(string provider, IReadOnlyList<string> ids, CancellationToken ct) => Task.CompletedTask;
}

public sealed class IngestionOptions
{
    public bool Enabled { get; set; } = true;
    /// <summary>Response size cap per provider payload (EONET open is ~6 MB today).</summary>
    public long MaxPayloadBytes { get; set; } = 64L * 1024 * 1024;
    public int MaxRetries { get; set; } = 3;
    public TimeSpan AttemptTimeout { get; set; } = TimeSpan.FromSeconds(20);
    public TimeSpan TotalTimeout { get; set; } = TimeSpan.FromSeconds(90);
    /// <summary>First retry delay; exponential with jitter after that.</summary>
    public TimeSpan RetryBaseDelay { get; set; } = TimeSpan.FromSeconds(2);
}

public sealed record RunResult(long RunId, string Status, int Attempts, UpsertOutcome? Outcome, ParseResult? Parsed, string? Error);

/// <summary>fetch → validate/normalise → transactional upsert → record the run → notify. A failure at any step writes no events
/// and leaves the last good data in place; the run row records the error.</summary>
public sealed class IngestionService(
    IHttpClientFactory http, EventStore store, IDbContextFactory<TerraDb> dbf, IEventNotifier notifier, TimeProvider clock,
    IOptions<IngestionOptions> options, ILogger<IngestionService> log)
{
    public const string HttpClientName = "providers";

    public async Task<RunResult> RunAsync(FeedSpec feed, CancellationToken ct = default)
    {
        var started = TerraJson.Seconds(clock.GetUtcNow());
        long runId;
        await using (var db = await dbf.CreateDbContextAsync(ct))
        {
            var run = new IngestionRun { Provider = feed.Provider, Feed = feed.Name, Status = "running", StartedAt = started };
            db.IngestionRuns.Add(run);
            await db.SaveChangesAsync(ct);
            runId = run.Id;
        }

        var sw = Stopwatch.StartNew();
        var attempts = new AttemptCounter();
        ParseResult? parsed = null;
        UpsertOutcome? outcome = null;
        string? error = null;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, feed.Url);
            req.Options.Set(AttemptCounter.Key, attempts);
            req.Headers.UserAgent.ParseAdd("TERRA-Earth-Intelligence/0.7 (+https://terra.edrian.dev/about)");
            using var res = await http.CreateClient(HttpClientName).SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!res.IsSuccessStatusCode) throw new HttpRequestException($"HTTP {(int)res.StatusCode}", null, res.StatusCode);
            if (res.Content.Headers.ContentLength > options.Value.MaxPayloadBytes) throw new InvalidDataException("payload larger than limit");
            await using var body = await res.Content.ReadAsStreamAsync(ct);
            await using var limited = new LimitedStream(body, options.Value.MaxPayloadBytes);
            var fetchedAt = clock.GetUtcNow();
            using var doc = await JsonDocument.ParseAsync(limited, cancellationToken: ct);
            parsed = feed.Parse(doc, fetchedAt);
            outcome = await store.UpsertAsync(parsed, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            error = ex switch
            {
                HttpRequestException h when h.StatusCode is { } sc => $"HTTP {(int)sc} {sc}",
                HttpRequestException h => $"network: {h.Message}",
                JsonException => "invalid JSON",
                ProviderPayloadException p => $"validation: {p.Message}",
                TaskCanceledException or TimeoutException or Polly.Timeout.TimeoutRejectedException => "timeout",
                _ => ex.Message,
            };
            log.LogWarning(ex, "Ingestion {Feed} failed after {Attempts} attempt(s): {Error}", feed.Name, attempts.Count, error);
        }

        var status = error is null ? "succeeded" : "failed";
        await using (var db = await dbf.CreateDbContextAsync(CancellationToken.None))
        {
            var run = await db.IngestionRuns.SingleAsync(r => r.Id == runId, CancellationToken.None);
            run.Status = status;
            run.FinishedAt = TerraJson.Seconds(clock.GetUtcNow());
            run.Attempts = attempts.Count;
            run.Error = error;
            run.SourceUpdatedAt = parsed?.SourceUpdatedAt;
            run.Fetched = parsed?.Events.Count ?? 0;
            run.Rejected = parsed?.Invalid.Count ?? 0;
            run.Excluded = parsed is null ? 0 : parsed.Excluded + parsed.Skipped;
            run.Inserted = outcome?.Inserted ?? 0;
            run.Updated = outcome?.Updated ?? 0;
            run.Unchanged = outcome?.Unchanged ?? 0;
            run.ObservationsAdded = outcome?.ObservationsAdded ?? 0;
            await db.SaveChangesAsync(CancellationToken.None);
        }

        if (outcome is { ChangedIds.Count: > 0 })
        {
            try
            {
                await notifier.EventsChangedAsync(feed.Provider, outcome.ChangedIds, ct);
            }
            catch (Exception ex)
            {
                log.LogWarning(ex, "Notifying changes for {Feed} failed", feed.Name); // data is committed; clients still poll
            }
        }
        log.LogInformation("Ingestion {Feed} {Status} in {Ms} ms: +{Inserted} ~{Updated} ={Unchanged} obs+{Obs} rejected {Rejected}",
            feed.Name, status, sw.ElapsedMilliseconds, outcome?.Inserted, outcome?.Updated, outcome?.Unchanged, outcome?.ObservationsAdded, parsed?.Invalid.Count);
        return new RunResult(runId, status, attempts.Count, outcome, parsed, error);
    }
}

/// <summary>Counts HTTP attempts (the resilience pipeline retries the same request message).</summary>
public sealed class AttemptCounter
{
    public static readonly HttpRequestOptionsKey<AttemptCounter> Key = new("terra.attempts");
    private int _count;
    public int Count => _count;
    public void Increment() => Interlocked.Increment(ref _count);
}

/// <summary>Sits inside the retry handler, so it sees every attempt.</summary>
public sealed class AttemptCountingHandler : DelegatingHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        if (request.Options.TryGetValue(AttemptCounter.Key, out var c)) c.Increment();
        return base.SendAsync(request, ct);
    }
}

/// <summary>Read-only stream that fails once more than <c>max</c> bytes have been read.</summary>
internal sealed class LimitedStream(Stream inner, long max) : Stream
{
    private long _read;
    public override bool CanRead => true;
    public override bool CanSeek => false;
    public override bool CanWrite => false;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => _read; set => throw new NotSupportedException(); }
    public override void Flush() { }
    public override int Read(byte[] buffer, int offset, int count) => Count(inner.Read(buffer, offset, count));
    public override async ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) => Count(await inner.ReadAsync(buffer, ct));
    public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken ct) => ReadAsync(buffer.AsMemory(offset, count), ct).AsTask();
    private int Count(int n)
    {
        _read += n;
        return _read > max ? throw new InvalidDataException("payload larger than limit") : n;
    }
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();
    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
    protected override void Dispose(bool disposing)
    {
        if (disposing) inner.Dispose();
        base.Dispose(disposing);
    }
}
