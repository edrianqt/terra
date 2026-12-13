using System.Collections.Concurrent;
using System.Net;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Terra.Core;
using Terra.Core.Ingestion;
using Testcontainers.PostgreSql;

namespace Terra.Tests;

/// <summary>One PostGIS container for the whole run; each test gets its own database (migrated from scratch).</summary>
public sealed class PostGisFixture : IAsyncLifetime
{
    public PostgreSqlContainer Container { get; } = new PostgreSqlBuilder()
        .WithImage("postgis/postgis:16-3.5")
        .WithDatabase("postgres").WithUsername("terra").WithPassword("terra")
        .Build();

    private int _n;

    public Task InitializeAsync() => Container.StartAsync();
    public Task DisposeAsync() => Container.DisposeAsync().AsTask();

    public async Task<string> NewDatabaseAsync()
    {
        var name = $"terra_t{Interlocked.Increment(ref _n)}_{Guid.NewGuid():N}"[..30];
        await using (var conn = new NpgsqlConnection(Container.GetConnectionString()))
        {
            await conn.OpenAsync();
            await using var cmd = new NpgsqlCommand($"CREATE DATABASE {name}", conn);
            await cmd.ExecuteNonQueryAsync();
        }
        return new NpgsqlConnectionStringBuilder(Container.GetConnectionString()) { Database = name, IncludeErrorDetail = true }.ConnectionString;
    }
}

[CollectionDefinition("postgis")]
public sealed class PostGisCollection : ICollectionFixture<PostGisFixture>;

/// <summary>Controllable clock for retention and staleness tests.</summary>
public sealed class FakeClock(DateTimeOffset start) : TimeProvider
{
    public DateTimeOffset Now { get; set; } = start;
    public override DateTimeOffset GetUtcNow() => Now;
}

/// <summary>Stand-in for provider HTTP endpoints: a scripted sequence of responses per URL (the last one repeats).</summary>
public sealed class StubProvider : HttpMessageHandler
{
    private readonly ConcurrentDictionary<string, ConcurrentQueue<Func<HttpResponseMessage>>> _scripts = new();
    private readonly ConcurrentDictionary<string, Func<HttpResponseMessage>> _last = new();
    public ConcurrentBag<string> Calls { get; } = [];
    public TimeSpan Delay { get; set; } = TimeSpan.Zero;

    public void Script(string url, params Func<HttpResponseMessage>[] responses)
    {
        var q = new ConcurrentQueue<Func<HttpResponseMessage>>(responses);
        _scripts[url] = q;
        _last[url] = responses[^1];
    }

    public static Func<HttpResponseMessage> Json(string body) => () => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, System.Text.Encoding.UTF8, "application/json") };
    public static Func<HttpResponseMessage> File(string fixture) => Json(System.IO.File.ReadAllText(Paths.Fixture(fixture)));
    public static Func<HttpResponseMessage> Status(HttpStatusCode code, string? retryAfter = null) => () =>
    {
        var r = new HttpResponseMessage(code) { Content = new StringContent("upstream error") };
        if (retryAfter is not null) r.Headers.TryAddWithoutValidation("Retry-After", retryAfter);
        return r;
    };

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var url = request.RequestUri!.ToString();
        Calls.Add(url);
        if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
        if (!_scripts.TryGetValue(url, out var q)) return new HttpResponseMessage(HttpStatusCode.NotFound);
        return (q.TryDequeue(out var next) ? next : _last[url])();
    }
}

public sealed class RecordingNotifier : IEventNotifier
{
    public ConcurrentQueue<(string Provider, IReadOnlyList<string> Ids)> Calls { get; } = new();
    public Task EventsChangedAsync(string provider, IReadOnlyList<string> ids, CancellationToken ct)
    {
        Calls.Enqueue((provider, ids));
        return Task.CompletedTask;
    }
}

/// <summary>Core services (no web host) wired to a test database, a stub provider and a fake clock.</summary>
public static class TestHost
{
    public static readonly DateTimeOffset FixtureTime = DateTimeOffset.Parse("2026-12-11T04:15:00Z");

    public static async Task<ServiceProvider> CreateAsync(string connectionString, StubProvider stub, FakeClock clock, RecordingNotifier? notifier = null, Action<Dictionary<string, string?>>? config = null)
    {
        var settings = new Dictionary<string, string?>
        {
            ["ConnectionStrings:Terra"] = connectionString,
            ["Ingestion:Enabled"] = "false",
            ["Ingestion:RetryBaseDelay"] = "00:00:00.010",
            ["Ingestion:AttemptTimeout"] = "00:00:05",
            ["Ingestion:TotalTimeout"] = "00:00:30",
            ["Retention:Enabled"] = "false",
        };
        config?.Invoke(settings);
        var cfg = new ConfigurationBuilder().AddInMemoryCollection(settings).Build();
        var services = new ServiceCollection();
        services.AddLogging(b => b.SetMinimumLevel(LogLevel.Warning));
        services.AddTerraCore(cfg);
        services.AddSingleton<TimeProvider>(clock);
        if (notifier is not null) services.AddSingleton<IEventNotifier>(notifier);
        services.AddHttpClient(IngestionService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => stub).SetHandlerLifetime(Timeout.InfiniteTimeSpan);
        var sp = services.BuildServiceProvider();
        await TerraCore.MigrateAsync(sp);
        return sp;
    }

    public static async Task<RunResult> Run(this ServiceProvider sp, FeedSpec feed)
    {
        await using var scope = sp.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IngestionService>().RunAsync(feed);
    }

    public static async Task<long> Scalar(this ServiceProvider sp, string sql)
    {
        await using var cmd = sp.GetRequiredService<NpgsqlDataSource>().CreateCommand(sql);
        return Convert.ToInt64(await cmd.ExecuteScalarAsync());
    }

    public static FeedSpec Feed(string name) => Feeds.Default.Single(f => f.Name == name);
}
