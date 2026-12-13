using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.DependencyInjection;
using Terra.Core.Ingestion;
using Terra.Core.Persistence;
using Terra.Core.Providers;
using static Terra.Tests.TestHost;

namespace Terra.Tests;

[Collection("postgis")]
public class IngestionTests(PostGisFixture pg)
{
    private static readonly FeedSpec Day = Feed("usgs:all_day");
    private static readonly FeedSpec Open = Feed("eonet:open");
    private static readonly FeedSpec Closed = Feed("eonet:closed");

    private async Task<(ServiceProvider Sp, StubProvider Stub, FakeClock Clock, RecordingNotifier Notes)> Host(Action<Dictionary<string, string?>>? config = null)
    {
        var stub = new StubProvider();
        var clock = new FakeClock(FixtureTime);
        var notes = new RecordingNotifier();
        var sp = await CreateAsync(await pg.NewDatabaseAsync(), stub, clock, notes, config);
        return (sp, stub, clock, notes);
    }

    [Fact]
    public async Task Migrations_create_the_guide_schema_with_spatial_and_time_indexes()
    {
        var (sp, _, _, _) = await Host();
        await using var _sp = sp;
        foreach (var t in new[] { "events", "event_observations", "ingestion_runs", "layer_catalog" })
            Assert.Equal(1, await sp.Scalar($"SELECT count(*) FROM information_schema.tables WHERE table_name = '{t}'"));
        Assert.Equal(1, await sp.Scalar("SELECT count(*) FROM pg_indexes WHERE tablename = 'events' AND indexdef LIKE '%USING gist (geometry)%'"));
        Assert.Equal(1, await sp.Scalar("SELECT count(*) FROM pg_indexes WHERE tablename = 'events' AND indexdef LIKE '%UNIQUE%(provider, provider_id)%'"));
        Assert.Equal(1, await sp.Scalar("SELECT count(*) FROM pg_indexes WHERE tablename = 'events' AND indexdef LIKE '%btree (observed_at)%'"));
        Assert.Equal(8, await sp.Scalar("SELECT count(*) FROM layer_catalog"));
    }

    [Fact]
    public async Task Usgs_ingest_then_replay_is_idempotent()
    {
        var (sp, stub, clock, notes) = await Host();
        await using var _sp = sp;
        stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));

        var first = await sp.Run(Day);
        Assert.True(first.Status == "succeeded", first.Error);
        Assert.Equal(1, first.Attempts);
        Assert.Equal(249, first.Outcome!.Inserted);
        Assert.Equal(249, first.Outcome.ObservationsAdded);
        Assert.Equal(249, await sp.Scalar("SELECT count(*) FROM events"));
        Assert.Single(notes.Calls);

        clock.Now += TimeSpan.FromMinutes(1);
        var replay = await sp.Run(Day);
        Assert.Equal((0, 0, 249, 0), (replay.Outcome!.Inserted, replay.Outcome.Updated, replay.Outcome.Unchanged, replay.Outcome.ObservationsAdded));
        Assert.Empty(replay.Outcome.ChangedIds);
        Assert.Single(notes.Calls); // no notification for a no-op
        Assert.Equal(249, await sp.Scalar("SELECT count(*) FROM event_observations"));
        Assert.Equal(1, await sp.Scalar("SELECT max(revision) FROM events"));
        Assert.Equal(249, await sp.Scalar($"SELECT count(*) FROM events WHERE last_seen_at = '{clock.Now:O}'"));
        Assert.Equal(2, await sp.Scalar("SELECT count(*) FROM ingestion_runs WHERE status = 'succeeded' AND fetched = 249 AND excluded = 3"));
    }

    [Fact]
    public async Task Usgs_revision_updates_once_and_an_older_replay_never_regresses()
    {
        var (sp, stub, clock, notes) = await Host();
        await using var _sp = sp;
        var original = File.ReadAllText(Paths.Fixture("usgs/2026-12-11_all_day.geojson"));
        var doc = JsonNode.Parse(original)!;
        var f0 = doc["features"]!.AsArray().First(f => f!["properties"]!["type"]!.GetValue<string>() == "earthquake")!;
        var id = f0["id"]!.GetValue<string>();
        f0["properties"]!["mag"] = 6.1;
        f0["properties"]!["status"] = "reviewed";
        f0["properties"]!["updated"] = f0["properties"]!["updated"]!.GetValue<long>() + 600_000;
        var revised = doc.ToJsonString();

        stub.Script(UsgsAdapter.DayFeed, StubProvider.Json(original), StubProvider.Json(revised), StubProvider.Json(original));
        await sp.Run(Day);
        clock.Now += TimeSpan.FromMinutes(1);
        var r2 = await sp.Run(Day);
        Assert.Equal((0, 1, 248, 1), (r2.Outcome!.Inserted, r2.Outcome.Updated, r2.Outcome.Unchanged, r2.Outcome.ObservationsAdded));
        Assert.Equal([$"usgs:{id}"], r2.Outcome.ChangedIds);
        Assert.Equal(2, await sp.Scalar($"SELECT revision FROM events WHERE id = 'usgs:{id}'"));

        clock.Now += TimeSpan.FromMinutes(1);
        var r3 = await sp.Run(Day); // the original (older `updated`) again
        Assert.Equal(0, r3.Outcome!.Updated);
        Assert.Equal(61, await sp.Scalar($"SELECT (magnitude * 10)::int FROM events WHERE id = 'usgs:{id}'"));

        var detail = await sp.GetRequiredService<EventQueries>().GetAsync($"usgs:{id}");
        var revisions = detail!.RawMetadata["revisions"]!.AsArray();
        Assert.Equal(2, revisions.Count);
        Assert.Equal("reviewed", revisions[^1]!["status"]!.GetValue<string>());
        Assert.Empty(detail.Observations);
    }

    [Fact]
    public async Task Eonet_open_then_closed_feed_closes_events_and_a_stale_open_snapshot_does_not_reopen_them()
    {
        var (sp, stub, clock, _) = await Host();
        await using var _sp = sp;
        stub.Script(EonetAdapter.OpenFeed, StubProvider.File("eonet/2026-12-11_events_open.geojson"));
        stub.Script(EonetAdapter.ClosedFeed, StubProvider.File("eonet/2026-12-13_events_closed_30d.geojson"));

        var open = await sp.Run(Open);
        Assert.Equal(7269, open.Outcome!.Inserted);
        var expectedObs = open.Parsed!.Events.Sum(e => e.Observations.Count);
        Assert.Equal(expectedObs, await sp.Scalar("SELECT count(*) FROM event_observations"));
        Assert.Equal(2, open.Parsed.Invalid.Count);

        clock.Now += TimeSpan.FromMinutes(15);
        var replay = await sp.Run(Open);
        Assert.Equal((0, 0, 0), (replay.Outcome!.Inserted, replay.Outcome.Updated, replay.Outcome.ObservationsAdded));

        // The real 30-day closed feed (13 Dec) ingests as closed events.
        clock.Now += TimeSpan.FromHours(1);
        var closedReal = await sp.Run(Closed);
        Assert.Equal("succeeded", closedReal.Status);
        Assert.All(closedReal.Parsed!.Events, e => Assert.NotNull(e.ValidTo));

        // Three events from the open snapshot are then published as closed (same observations, `closed` set).
        var openDoc = JsonNode.Parse(File.ReadAllText(Paths.Fixture("eonet/2026-12-11_events_open.geojson")))!;
        var pick = open.Parsed.Events.Where(e => e.Category == "volcanoes").Take(3).Select(e => e.ProviderId).ToHashSet();
        var closing = new JsonArray([.. openDoc["features"]!.AsArray()
            .Where(f => pick.Contains(f!["properties"]!["id"]!.GetValue<string>()))
            .Select(f => { var c = f!.DeepClone(); c["properties"]!["closed"] = "2026-12-12T00:00:00Z"; return c; })]);
        stub.Script(EonetAdapter.ClosedFeed, StubProvider.Json(new JsonObject { ["type"] = "FeatureCollection", ["features"] = closing }.ToJsonString()));
        clock.Now += TimeSpan.FromHours(1);
        var closing1 = await sp.Run(Closed);
        Assert.Equal((0, 3), (closing1.Outcome!.Inserted, closing1.Outcome.Updated));
        Assert.Equal(3, await sp.Scalar($"SELECT count(*) FROM events WHERE provider_id IN ({string.Join(",", pick.Select(p => $"'{p}'"))}) AND quality = 'closed' AND valid_to = '2026-12-12T00:00:00Z'"));

        // A stale open snapshot (11 Dec, same latest observations) must not reopen them.
        clock.Now += TimeSpan.FromMinutes(15);
        var stale = await sp.Run(Open);
        Assert.Equal(0, stale.Outcome!.Updated);
        Assert.Equal(3, await sp.Scalar($"SELECT count(*) FROM events WHERE provider_id IN ({string.Join(",", pick.Select(p => $"'{p}'"))}) AND quality = 'closed'"));
    }

    [Fact]
    public async Task Transient_errors_are_retried_with_backoff_and_succeed()
    {
        var (sp, stub, _, _) = await Host();
        await using var _sp = sp;
        stub.Script(UsgsAdapter.DayFeed, StubProvider.Status(HttpStatusCode.ServiceUnavailable), StubProvider.Status(HttpStatusCode.TooManyRequests, "0"),
            StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        var r = await sp.Run(Day);
        Assert.Equal("succeeded", r.Status);
        Assert.Equal(3, r.Attempts);
        Assert.Equal(3, await sp.Scalar("SELECT attempts FROM ingestion_runs"));
    }

    [Theory]
    [InlineData("503")]
    [InlineData("malformed")]
    [InlineData("shape")]
    [InlineData("timeout")]
    public async Task Failures_are_recorded_and_keep_the_last_good_data(string mode)
    {
        var (sp, stub, clock, notes) = await Host(c => c["Ingestion:AttemptTimeout"] = "00:00:00.300");
        await using var _sp = sp;
        stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        await sp.Run(Day);
        clock.Now += TimeSpan.FromMinutes(1);

        switch (mode)
        {
            case "503": stub.Script(UsgsAdapter.DayFeed, StubProvider.Status(HttpStatusCode.ServiceUnavailable)); break;
            case "malformed": stub.Script(UsgsAdapter.DayFeed, StubProvider.Json("{\"type\":\"FeatureCollection\",\"features\":[")); break;
            case "shape": stub.Script(UsgsAdapter.DayFeed, StubProvider.Json("{\"type\":\"FeatureCollection\",\"features\":[]}")); break; // no metadata
            case "timeout": stub.Delay = TimeSpan.FromSeconds(2); break;
        }
        var r = await sp.Run(Day);
        Assert.Equal("failed", r.Status);
        Assert.Equal(mode switch { "503" => "HTTP 503 ServiceUnavailable", "malformed" => "invalid JSON", "timeout" => "timeout", _ => r.Error }, r.Error);
        if (mode == "shape") Assert.StartsWith("validation:", r.Error);
        Assert.Equal(mode is "503" or "timeout" ? 4 : 1, r.Attempts); // 1 + 3 retries for transient errors only
        Assert.Equal(249, await sp.Scalar("SELECT count(*) FROM events"));
        Assert.Single(notes.Calls);

        var status = await sp.GetRequiredService<Terra.Core.ProviderStatusService>().GetAsync(["usgs"], new Dictionary<string, int>());
        Assert.False(status[0].Ok);
        Assert.Equal(r.Error, status[0].Error);
        Assert.NotNull(status[0].FetchedAt); // last good data is still there
    }

    [Fact]
    public async Task A_database_error_rolls_back_the_whole_run()
    {
        var (sp, stub, _, _) = await Host();
        await using var _sp = sp;
        const string F = """{"type":"Feature","id":"ID","properties":{"time":1765426500000,"updated":1765426500000,"url":"https://e.x/ID","type":"earthquake","title":"TITLE","mag":1,"magType":"ml","status":"automatic"},"geometry":{"type":"Point","coordinates":[120,14,5]}}""";
        // PostgreSQL text cannot hold U+0000: the second row fails inside the transaction.
        var json = $$"""{"type":"FeatureCollection","metadata":{"generated":1765426500000},"features":[{{F.Replace("ID", "ok1").Replace("TITLE", "fine")}},{{F.Replace("ID", "bad1").Replace("TITLE", "nul\\u0000title")}}]}""";
        stub.Script(UsgsAdapter.DayFeed, StubProvider.Json(json));
        var r = await sp.Run(Day);
        Assert.Equal("failed", r.Status);
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM events"));
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM event_observations"));
    }

    [Fact]
    public async Task Concurrent_runs_of_the_same_feed_do_not_duplicate_rows()
    {
        var (sp, stub, _, _) = await Host();
        await using var _sp = sp;
        stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        var results = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => sp.Run(Day)));
        Assert.All(results, r => Assert.Equal("succeeded", r.Status));
        Assert.Equal(249, results.Sum(r => r.Outcome!.Inserted));
        Assert.Equal(249, await sp.Scalar("SELECT count(*) FROM events"));
        Assert.Equal(249, await sp.Scalar("SELECT count(*) FROM event_observations"));
    }

    [Fact]
    public async Task Retention_removes_old_events_observations_and_run_history()
    {
        var (sp, stub, clock, _) = await Host();
        await using var _sp = sp;
        stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        stub.Script(EonetAdapter.OpenFeed, StubProvider.File("eonet/2026-12-11_events_open.geojson"));
        await sp.Run(Day);
        await sp.Run(Open);
        var retention = sp.GetRequiredService<RetentionService>();

        clock.Now = FixtureTime + TimeSpan.FromDays(10);
        var none = await retention.RunAsync();
        Assert.Equal(new RetentionResult(0, 0, 0), none);

        clock.Now = FixtureTime + TimeSpan.FromDays(91);
        var r = await retention.RunAsync();
        Assert.Equal(249, r.Earthquakes);
        Assert.Equal(0, r.EonetEvents); // EONET is kept a year after it was last seen
        Assert.Equal(2, r.Runs);
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM event_observations o JOIN events e ON e.id = o.event_id WHERE e.provider = 'usgs'"));
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM event_observations WHERE event_id LIKE 'usgs:%'"));

        clock.Now = FixtureTime + TimeSpan.FromDays(366);
        Assert.Equal(7269, (await retention.RunAsync()).EonetEvents);
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM events"));
        Assert.Equal(0, await sp.Scalar("SELECT count(*) FROM event_observations"));
    }
}
