using Microsoft.Extensions.DependencyInjection;
using Terra.Core.Domain;
using Terra.Core.Persistence;
using Terra.Core.Providers;
using static Terra.Tests.TestHost;

namespace Terra.Tests;

/// <summary>SQL listing must equal an in-memory oracle that applies the Next.js listEvents rules to the adapter output.</summary>
[Collection("postgis")]
public class QueryTests(PostGisFixture pg) : IAsyncLifetime
{
    private ServiceProvider _sp = null!;
    private List<CanonicalEvent> _all = null!;

    public async Task InitializeAsync()
    {
        var stub = new StubProvider();
        stub.Script(UsgsAdapter.DayFeed, StubProvider.File("usgs/2026-12-11_all_day.geojson"));
        stub.Script(EonetAdapter.OpenFeed, StubProvider.File("eonet/2026-12-11_events_open.geojson"));
        _sp = await CreateAsync(await pg.NewDatabaseAsync(), stub, new FakeClock(FixtureTime));
        var a = await _sp.Run(Feed("usgs:all_day"));
        var b = await _sp.Run(Feed("eonet:open"));
        _all = [.. a.Parsed!.Events, .. b.Parsed!.Events];
    }

    public Task DisposeAsync() => _sp.DisposeAsync().AsTask();

    private static bool InBox(Coordinate2 c, double[] b)
    {
        if (c.Lat < b[1] || c.Lat > b[3]) return false;
        return b[0] <= b[2] ? c.Lon >= b[0] && c.Lon <= b[2] : c.Lon >= b[0] || c.Lon <= b[2];
    }

    private readonly record struct Coordinate2(double Lon, double Lat);

    private List<string> Oracle(EventsQuery q) => [.. _all
        .Where(e => q.Categories is null || q.Categories.Contains(e.Category))
        .Where(e => e.Provider == "eonet"
            ? (e.ValidFrom ?? e.ObservedAt) <= q.To && (e.ValidTo ?? DateTimeOffset.MaxValue) >= q.From
            : e.ObservedAt >= q.From && e.ObservedAt <= q.To)
        .Where(e => q.MinMagnitude is null || e.Category != "earthquakes" || (e.Magnitude is { } m && m >= q.MinMagnitude))
        .Where(e => q.BBox is null || InBox(new Coordinate2(EventAnchor.Of(e.Geometry).X, EventAnchor.Of(e.Geometry).Y), q.BBox))
        .OrderByDescending(e => e.ObservedAt).ThenBy(e => e.Id, StringComparer.Ordinal)
        .Select(e => e.Id)];

    public static TheoryData<string?, string?, string?, string?, string?> Cases => new()
    {
        { null, "2026-12-10T04:15:00Z", "2026-12-11T04:15:00Z", null, null },
        { "earthquakes", "2026-12-11T00:00:00Z", "2026-12-11T04:15:00Z", null, "2.5" },
        { "wildfires,volcanoes", "2026-11-01T00:00:00Z", "2026-12-11T04:15:00Z", "-130,20,-60,55", null },
        { null, "2026-12-01T00:00:00Z", "2026-12-11T04:15:00Z", "115,5,135,25", null },          // Philippine PAR bbox
        { null, "2026-12-01T00:00:00Z", "2026-12-11T04:15:00Z", "170,-60,-170,70", null },       // crosses the antimeridian
        { "seaLakeIce,severeStorms", "2025-12-11T04:15:00Z", "2026-12-11T04:15:00Z", null, null },
        { "volcanoes", "2020-01-01T00:00:00Z", "2020-06-01T00:00:00Z", null, null },             // before every volcano began
    };

    [Theory]
    [MemberData(nameof(Cases))]
    public async Task Sql_listing_matches_the_oracle(string? category, string? from, string? to, string? bbox, string? minMag)
    {
        var (q, problems) = EventsQuery.Parse(bbox, from, to, category, minMag, null, "10000", FixtureTime);
        Assert.Empty(problems);
        var page = await _sp.GetRequiredService<EventQueries>().ListAsync(q!);
        Assert.Equal(Oracle(q!), page.Events.Select(e => e.Id).ToList());
        Assert.Null(page.NextCursor);
    }

    [Fact]
    public async Task Cursor_paging_returns_every_event_once_in_order()
    {
        var queries = _sp.GetRequiredService<EventQueries>();
        var (q, _) = EventsQuery.Parse(null, "2026-11-01T00:00:00Z", "2026-12-11T04:15:00Z", null, null, null, "250", FixtureTime);
        var expected = Oracle(q!);
        var seen = new List<string>();
        string? cursor = null;
        var pages = 0;
        do
        {
            var (pq, problems) = EventsQuery.Parse(null, "2026-11-01T00:00:00Z", "2026-12-11T04:15:00Z", null, null, cursor, "250", FixtureTime);
            Assert.Empty(problems);
            var page = await queries.ListAsync(pq!);
            seen.AddRange(page.Events.Select(e => e.Id));
            cursor = page.NextCursor;
            Assert.True(cursor is null || cursor.Length <= 64, $"cursor too long: {cursor}");
            pages++;
        } while (cursor is not null);
        Assert.True(pages > 2);
        Assert.Equal(expected, seen);
    }

    [Theory]
    [InlineData("181,0,10,10", null, null, null, "bbox")]
    [InlineData("0,10,10,5", null, null, null, "bbox")]
    [InlineData(null, "2024-01-01T00:00:00Z", "2026-01-01T00:00:00Z", null, "from/to")]
    [InlineData(null, "2026-12-11T00:00:00Z", "2026-12-10T00:00:00Z", null, "from")]
    [InlineData(null, "2026-12-11T00:00:00+08:00", null, null, "from")]
    [InlineData(null, null, null, "earthquakes,meteors", "category")]
    public void Unbounded_or_malformed_queries_are_rejected(string? bbox, string? from, string? to, string? category, string problem)
    {
        var (q, problems) = EventsQuery.Parse(bbox, from, to, category, null, null, null, FixtureTime);
        Assert.Null(q);
        Assert.Contains(problems, p => p.StartsWith(problem));
    }

    [Theory]
    [InlineData("0")]
    [InlineData("10001")]
    [InlineData("abc")]
    public void Limit_is_bounded(string limit) => Assert.Null(EventsQuery.Parse(null, null, null, null, null, null, limit, FixtureTime).Query);

    [Fact]
    public async Task Analytics_counts_equal_the_listing()
    {
        var queries = _sp.GetRequiredService<EventQueries>();
        var (q, _) = EventsQuery.Parse("115,5,135,25", "2026-11-11T00:00:00Z", "2026-12-11T04:15:00Z", null, null, null, "10000", FixtureTime);
        var list = await queries.ListAsync(q!);
        var counts = await queries.CountsAsync(q!, "day", "Asia/Manila");
        Assert.Equal(list.Events.Count, counts.Sum(c => c.Count));
        Assert.All(counts, c => Assert.Matches(@"^\d{4}-\d{2}-\d{2}$", c.Bucket));
        foreach (var g in list.Events.GroupBy(e => e.Category))
            Assert.Equal(g.Count(), counts.Where(c => c.Category == g.Key).Sum(c => c.Count));
    }

    [Fact]
    public async Task Details_carry_eonet_observations_in_time_order()
    {
        var multi = _all.Where(e => e.Observations.Count > 3).OrderByDescending(e => e.Observations.Count).First();
        var ev = await _sp.GetRequiredService<EventQueries>().GetAsync(multi.Id);
        Assert.NotNull(ev);
        Assert.Equal(multi.Observations.Count, ev.Observations.Count);
        Assert.Equal(multi.Observations.Select(o => o.At), ev.Observations.Select(o => o.At));
        Assert.True(ev.Observations.Last().Geometry.EqualsExact(multi.Geometry));
    }
}
