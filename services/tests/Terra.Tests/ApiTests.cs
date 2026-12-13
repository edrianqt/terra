using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using Terra.Api;
using Terra.Core.Ingestion;
using Terra.Core.Providers;

namespace Terra.Tests;

public sealed class TerraApiFactory(string connectionString, StubProvider stub, int perMinute = 1000) : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:Terra", connectionString);
        builder.UseSetting("Ingestion:Enabled", "false");
        builder.UseSetting("Retention:Enabled", "false");
        builder.UseSetting("Ingestion:RetryBaseDelay", "00:00:00.010");
        builder.UseSetting("RateLimit:PerMinute", perMinute.ToString());
        builder.ConfigureServices(s => s.AddHttpClient(IngestionService.HttpClientName).ConfigurePrimaryHttpMessageHandler(() => stub).SetHandlerLifetime(Timeout.InfiniteTimeSpan));
    }

    public async Task<RunResult> IngestAsync(string feed)
    {
        await using var scope = Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<IngestionService>().RunAsync(Feeds.Default.Single(f => f.Name == feed));
    }
}

[Collection("postgis")]
public class ApiTests(PostGisFixture pg) : IAsyncLifetime
{
    private TerraApiFactory _app = null!;
    private HttpClient _http = null!;
    private readonly StubProvider _stub = new();
    private static readonly string Artifacts = Path.Combine(Paths.Root, "services", "artifacts");

    public async Task InitializeAsync()
    {
        _stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        _stub.Script(EonetAdapter.OpenFeed, StubProvider.File("eonet/2026-12-11_events_open.geojson"));
        _app = new TerraApiFactory(await pg.NewDatabaseAsync(), _stub);
        _http = _app.CreateClient();
        Assert.Equal("succeeded", (await _app.IngestAsync("usgs:all_day")).Status);
        Assert.Equal("succeeded", (await _app.IngestAsync("eonet:open")).Status);
        Directory.CreateDirectory(Artifacts);
    }

    public async Task DisposeAsync() => await _app.DisposeAsync();

    private async Task<JsonObject> GetJson(string url, HttpStatusCode expected = HttpStatusCode.OK, string? artifact = null)
    {
        var res = await _http.GetAsync(url);
        var text = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == expected, $"{url}: {(int)res.StatusCode} {text[..Math.Min(300, text.Length)]}");
        if (artifact is not null) await File.WriteAllTextAsync(Path.Combine(Artifacts, artifact), text);
        return JsonNode.Parse(text)!.AsObject();
    }

    [Fact]
    public async Task Health_endpoints_report_the_database()
    {
        var live = await _http.GetAsync("/health/live");
        Assert.Equal(HttpStatusCode.OK, live.StatusCode);
        var ready = await _http.GetAsync("/health/ready");
        Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
    }

    [Fact]
    public async Task Events_endpoint_returns_the_envelope_and_writes_contract_artifacts()
    {
        var usgs = await GetJson("/api/events?category=earthquakes&from=2026-12-10T04:15:00Z&to=2026-12-11T04:15:00Z", artifact: "events_usgs.json");
        foreach (var k in new[] { "data", "fetchedAt", "sourceUpdatedAt", "stale", "nextCursor", "warnings", "providers" }) Assert.True(usgs.ContainsKey(k), k);
        Assert.Equal(249, usgs["data"]!.AsArray().Count);
        var p = usgs["providers"]!.AsArray().Single()!;
        Assert.Equal("usgs", p["provider"]!.GetValue<string>());
        Assert.True(p["ok"]!.GetValue<bool>());
        Assert.Equal(249, p["count"]!.GetValue<int>());
        var generated = JsonNode.Parse(File.ReadAllText(Paths.Fixture("golden/usgs_all_day.json")))!["sourceUpdatedAt"]!.GetValue<string>();
        Assert.Equal(generated, p["sourceUpdatedAt"]!.GetValue<string>()); // USGS metadata.generated, not our fetch time
        Assert.Equal(generated, usgs["sourceUpdatedAt"]!.GetValue<string>());

        var eonet = await GetJson("/api/events?category=volcanoes,wildfires,severeStorms,seaLakeIce&from=2026-11-01T00:00:00Z&to=2026-12-11T04:15:00Z&bbox=100,-15,160,30", artifact: "events_eonet_region.json");
        Assert.NotEmpty(eonet["data"]!.AsArray());
        Assert.All(eonet["data"]!.AsArray(), e => Assert.Empty(e!["observations"]!.AsArray())); // list responses are slim
        Assert.Contains(eonet["warnings"]!.AsArray(), w => w!["code"]!.GetValue<string>() == "invalid-coordinates");

        var paged = await GetJson("/api/events?from=2026-12-01T00:00:00Z&to=2026-12-11T04:15:00Z&limit=100", artifact: "events_paged.json");
        Assert.NotNull(paged["nextCursor"]!.GetValue<string>());
    }

    [Fact]
    public async Task Event_details_include_observations_or_revisions()
    {
        var list = await GetJson("/api/events?category=severeStorms,seaLakeIce&from=2026-01-01T00:00:00Z&to=2026-12-11T04:15:00Z");
        var id = list["data"]!.AsArray().First()!["id"]!.GetValue<string>();
        var detail = await GetJson($"/api/events/{Uri.EscapeDataString(id)}", artifact: "event_detail_eonet.json");
        Assert.NotEmpty(detail["data"]!["observations"]!.AsArray());

        var quake = await GetJson("/api/events/usgs:ci41588656", artifact: "event_detail_usgs.json");
        Assert.Single(quake["data"]!["rawMetadata"]!["revisions"]!.AsArray());

        await GetJson("/api/events/usgs:nope000", HttpStatusCode.NotFound);
        await GetJson("/api/events/nocolon", HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData("bbox=200,0,10,10")]
    [InlineData("from=2024-01-01T00:00:00Z&to=2026-01-01T00:00:00Z")]
    [InlineData("limit=0")]
    [InlineData("category=meteors")]
    [InlineData("from=2026-12-11T00:00:00%2B08:00")]
    [InlineData("cursor=%%%")]
    public async Task Bad_queries_get_400_with_issues(string qs)
    {
        var body = await GetJson($"/api/events?{qs}", HttpStatusCode.BadRequest);
        Assert.Equal("invalid query", body["error"]!.GetValue<string>());
        Assert.NotEmpty(body["issues"]!.AsArray());
    }

    [Fact]
    public async Task Layers_and_analytics()
    {
        var layers = await GetJson("/api/layers", artifact: "layers.json");
        var data = layers["data"]!.AsArray();
        Assert.Equal(8, data.Count);
        Assert.Contains(data, l => l!["id"]!.GetValue<string>() == "earthquakes" && l["available"]!.GetValue<bool>() && l["storage"]!.GetValue<string>() == "persisted");
        Assert.Contains(data, l => l!["id"]!.GetValue<string>() == "imagery" && l["storage"]!.GetValue<string>() == "streamed");

        const string Q = "from=2026-11-11T00:00:00Z&to=2026-12-11T04:15:00Z&bbox=115,5,135,25";
        var a = await GetJson($"/api/analytics?{Q}&bucket=day&tz=Asia/Manila", artifact: "analytics.json");
        var list = await GetJson($"/api/events?{Q}");
        Assert.Equal(list["data"]!.AsArray().Count, a["data"]!["rows"]!.AsArray().Sum(r => r!["count"]!.GetValue<int>()));
        await GetJson($"/api/analytics?{Q}&tz=Mars/Olympus", HttpStatusCode.BadRequest);
        await GetJson("/api/analytics?from=2026-01-01T00:00:00Z&to=2026-12-01T00:00:00Z&bucket=hour", HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task SignalR_pushes_changed_ids_and_the_output_cache_is_evicted()
    {
        const string Url = "/api/events?category=earthquakes&from=2026-12-10T04:15:00Z&to=2026-12-12T04:15:00Z";
        var before = await GetJson(Url); // now cached
        var hub = new HubConnectionBuilder()
            .WithUrl(new Uri(_app.Server.BaseAddress, "/hubs/events"), o => o.HttpMessageHandlerFactory = _ => _app.Server.CreateHandler())
            .Build();
        var got = new TaskCompletionSource<EventsChanged>(TaskCreationOptions.RunContinuationsAsynchronously);
        hub.On<EventsChanged>("eventsChanged", m => got.TrySetResult(m));
        await hub.StartAsync();

        // A new quake appears in the feed.
        var doc = JsonNode.Parse(File.ReadAllText(Paths.Fixture("usgs/2026-12-11_all_day.geojson")))!;
        var clone = doc["features"]![0]!.DeepClone();
        clone["id"] = "zz9999999";
        clone["properties"]!["type"] = "earthquake";
        doc["features"]!.AsArray().Add(clone);
        _stub.Script(UsgsAdapter.DayFeed, StubProvider.Json(doc.ToJsonString()));
        var run = await _app.IngestAsync("usgs:all_day");
        Assert.Equal(1, run.Outcome!.Inserted);

        var msg = await got.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal("usgs", msg.Provider);
        Assert.Equal(["usgs:zz9999999"], msg.Ids);
        Assert.False(msg.Truncated);
        await hub.DisposeAsync();

        var after = await GetJson(Url);
        Assert.Equal(before["data"]!.AsArray().Count + 1, after["data"]!.AsArray().Count);
    }

    [Fact]
    public async Task Cors_allows_only_configured_origins()
    {
        async Task<string?> Acao(string origin)
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, "/api/layers");
            req.Headers.Add("Origin", origin);
            var res = await _http.SendAsync(req);
            return res.Headers.TryGetValues("Access-Control-Allow-Origin", out var v) ? v.Single() : null;
        }
        Assert.Equal("https://terra.edrian.dev", await Acao("https://terra.edrian.dev"));
        Assert.Null(await Acao("https://evil.example"));
    }

    [Fact]
    public async Task Public_endpoints_are_rate_limited()
    {
        await using var limited = new TerraApiFactory(await pg.NewDatabaseAsync(), _stub, perMinute: 5);
        var http = limited.CreateClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 7; i++) codes.Add((await http.GetAsync($"/api/layers?i={i}")).StatusCode);
        Assert.Equal(5, codes.Count(c => c == HttpStatusCode.OK));
        Assert.Equal(HttpStatusCode.TooManyRequests, codes[^1]);
    }
}
