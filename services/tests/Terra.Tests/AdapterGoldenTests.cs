using System.Text.Json;
using System.Text.Json.Nodes;
using NetTopologySuite.Geometries;
using Terra.Core.Domain;
using Terra.Core.Providers;

namespace Terra.Tests;

/// <summary>The .NET adapters must normalise the shared fixtures exactly like the TypeScript normalisers
/// (golden files written by tests/unit/golden.test.ts).</summary>
public class AdapterGoldenTests
{
    private static readonly DateTimeOffset Fetched = DateTimeOffset.Parse("2026-12-11T04:15:00Z");

    private static JsonObject Compact(CanonicalEvent e)
    {
        Coordinate[] pts = e.Geometry switch
        {
            Point p => [p.Coordinate],
            LineString l => l.Coordinates,
            Polygon poly => [.. new[] { poly.ExteriorRing }.Concat(poly.InteriorRings).SelectMany(r => r.Coordinates)],
            _ => throw new InvalidOperationException(),
        };
        static JsonArray Xy(Coordinate c) => [c.X, c.Y];
        return new JsonObject
        {
            ["id"] = e.Id, ["category"] = e.Category, ["title"] = e.Title,
            ["geometry"] = new JsonObject { ["type"] = e.Geometry.GeometryType, ["n"] = pts.Length, ["first"] = Xy(pts[0]), ["last"] = Xy(pts[^1]) },
            ["observedAt"] = TerraJson.Iso(e.ObservedAt), ["updatedAt"] = e.UpdatedAt is { } u ? TerraJson.Iso(u) : null,
            ["validFrom"] = e.ValidFrom is { } f ? TerraJson.Iso(f) : null, ["validTo"] = e.ValidTo is { } t ? TerraJson.Iso(t) : null,
            ["magnitude"] = e.Magnitude, ["unit"] = e.Unit, ["depthKm"] = e.DepthKm, ["sourceUrl"] = e.SourceUrl, ["quality"] = e.Quality,
            ["sourceIds"] = new JsonArray([.. e.Sources.Select(s => (JsonNode?)s.Id)]), ["observationCount"] = e.Observations.Count,
        };
    }

    private static void AssertSameEvents(JsonArray golden, IReadOnlyList<CanonicalEvent> events)
    {
        Assert.Equal(golden.Count, events.Count);
        for (var i = 0; i < events.Count; i++)
        {
            var mine = Compact(events[i]);
            var want = golden[i]!.AsObject();
            foreach (var (key, value) in want)
                Assert.True(JsonNode.DeepEquals(value, mine[key]), $"event {i} ({want["id"]}) field '{key}': golden {value?.ToJsonString()} vs .NET {mine[key]?.ToJsonString()}");
        }
    }

    [Fact]
    public void Usgs_all_day_matches_typescript_golden()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Paths.Fixture("usgs/2026-12-11_all_day.geojson")));
        var r = UsgsAdapter.Parse(doc, Fetched);
        var golden = JsonNode.Parse(File.ReadAllText(Paths.Fixture("golden/usgs_all_day.json")))!.AsObject();
        Assert.Equal(golden["excluded"]!.GetValue<int>(), r.Excluded);
        Assert.Equal(golden["duplicates"]!.GetValue<int>(), r.Duplicates);
        Assert.Equal(golden["sourceUpdatedAt"]!.GetValue<string>(), TerraJson.Iso(r.SourceUpdatedAt!.Value));
        Assert.Empty(r.Invalid);
        AssertSameEvents(golden["events"]!.AsArray(), r.Events);
    }

    [Fact]
    public void Eonet_open_matches_typescript_golden()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Paths.Fixture("eonet/2026-12-11_events_open.geojson")));
        var r = EonetAdapter.Parse(doc, Fetched);
        var golden = JsonNode.Parse(File.ReadAllText(Paths.Fixture("golden/eonet_open.json")))!.AsObject();
        Assert.Equal(golden["skipped"]!.GetValue<int>(), r.Skipped);
        Assert.Equal(golden["invalid"]!.AsArray().Select(x => x!.GetValue<string>()).Order(), r.Invalid.Order());
        AssertSameEvents(golden["events"]!.AsArray(), r.Events);
    }

    [Fact]
    public void Eonet_closed_feed_sets_validTo_and_quality()
    {
        using var doc = JsonDocument.Parse(File.ReadAllText(Paths.Fixture("eonet/2026-12-13_events_closed_30d.geojson")));
        var r = EonetAdapter.Parse(doc, Fetched);
        Assert.NotEmpty(r.Events);
        Assert.All(r.Events, e =>
        {
            Assert.Equal("closed", e.Quality);
            Assert.NotNull(e.ValidTo);
        });
        var first = r.Events.First(e => e.ProviderId == "EONET_27073");
        Assert.Equal("2026-12-10T00:00:00Z", TerraJson.Iso(first.ValidTo!.Value));
    }

    [Theory]
    [InlineData("""{"type":"FeatureCollection","features":[{"type":"Feature","id":"x1","properties":{"time":1765426500000,"updated":null,"url":"https://e.x/1","type":"earthquake","title":"t","mag":1,"magType":"ml","status":"automatic"},"geometry":{"type":"Point","coordinates":[200,10,5]}}],"metadata":{"generated":1765426500000}}""", "usgs")]
    [InlineData("""{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"id":"E1","title":"t","categories":[{"id":"volcanoes","title":"V"}],"date":"2026-12-01T00:00:00Z"},"geometry":{"type":"Point","coordinates":[10,95]}}]}""", "eonet")]
    public void Impossible_coordinates_are_rejected_and_reported(string json, string provider)
    {
        using var doc = JsonDocument.Parse(json);
        var r = provider == "usgs" ? UsgsAdapter.Parse(doc, Fetched) : EonetAdapter.Parse(doc, Fetched);
        Assert.Empty(r.Events);
        Assert.Single(r.Invalid);
    }

    [Theory]
    [InlineData("""{"type":"Feature"}""")]
    [InlineData("""{"type":"FeatureCollection","metadata":{}}""")]
    [InlineData("""[]""")]
    public void Wrong_shape_throws_so_nothing_is_written(string json)
    {
        using var doc = JsonDocument.Parse(json);
        Assert.Throws<ProviderPayloadException>(() => UsgsAdapter.Parse(doc, Fetched));
    }

    [Fact]
    public void Usgs_revision_keeps_latest_updated()
    {
        const string F = """{"type":"Feature","id":"a","properties":{"time":1765426500000,"updated":UPD,"url":"https://e.x/a","type":"earthquake","title":"TITLE","mag":MAG,"magType":"ml","status":"automatic"},"geometry":{"type":"Point","coordinates":[120,14,10]}}""";
        var json = $$"""{"type":"FeatureCollection","metadata":{"generated":1765426600000},"features":[{{F.Replace("UPD", "1765426600000").Replace("MAG", "5.1").Replace("TITLE", "new")}},{{F.Replace("UPD", "1765426550000").Replace("MAG", "4.9").Replace("TITLE", "old")}}]}""";
        using var doc = JsonDocument.Parse(json);
        var r = UsgsAdapter.Parse(doc, Fetched);
        var e = Assert.Single(r.Events);
        Assert.Equal(5.1, e.Magnitude);
        Assert.Equal(1, r.Duplicates);
    }
}

internal static class Paths
{
    public static string Root { get; } = Find();

    private static string Find()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, "data", "fixtures")) && File.Exists(Path.Combine(d.FullName, "AGENTS.md"))) return d.FullName;
        throw new DirectoryNotFoundException("repo root with data/fixtures not found");
    }

    public static string Fixture(string rel) => Path.Combine(Root, "data", "fixtures", rel);
}
