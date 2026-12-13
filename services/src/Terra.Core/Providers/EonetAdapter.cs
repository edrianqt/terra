using System.Text.Json;
using System.Text.Json.Nodes;
using NetTopologySuite.Geometries;
using Terra.Core.Domain;

namespace Terra.Core.Providers;

/// <summary>NASA EONET v3 GeoJSON (one feature per observation) → canonical events grouped by id.
/// Same rules as apps/web/lib/server/providers/eonet.ts, plus closed-event handling for persistence:
/// an event with a `closed` date gets validTo = closed and quality "closed".</summary>
public static class EonetAdapter
{
    public const string Provider = "eonet";
    public const string OpenFeed = "https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open";
    public const string ClosedFeed = "https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=closed&days=30";

    public static ParseResult Parse(JsonDocument doc, DateTimeOffset fetchedAt)
    {
        var root = doc.RootElement;
        if (root.Str("type") != "FeatureCollection") throw new ProviderPayloadException(Provider, "not a FeatureCollection");
        var features = root.Req("features", JsonValueKind.Array, Provider);

        var groups = new Dictionary<string, List<JsonElement>>(StringComparer.Ordinal);
        var order = new List<string>();
        foreach (var f in features.EnumerateArray())
        {
            var p = f.Opt("properties");
            var id = p?.Str("id");
            if (id is null || p!.Value.Opt("categories") is not { ValueKind: JsonValueKind.Array } cats || cats.GetArrayLength() == 0 || p.Value.Str("title") is null)
                throw new ProviderPayloadException(Provider, "feature without id, title or categories");
            if (!groups.TryGetValue(id, out var list))
            {
                groups[id] = list = [];
                order.Add(id);
            }
            list.Add(f);
        }

        var events = new List<CanonicalEvent>(groups.Count);
        var invalid = new List<string>();
        var skipped = 0;
        var fetched = TerraJson.Seconds(fetchedAt);
        foreach (var id in order)
        {
            var fs = groups[id];
            var obs = new List<Observation>();
            foreach (var f in fs)
            {
                var p = f.GetProperty("properties");
                var at = FeatureDate(p);
                if (at is null) continue;
                var geom = f.Opt("geometry") is { } g ? Geo.Parse(g) : null;
                if (geom is null)
                {
                    invalid.Add(id); // out-of-range or malformed geometry: rejected and reported
                    continue;
                }
                obs.Add(new Observation(at.Value, geom, p.Num("magnitudeValue"), p.Str("magnitudeUnit")));
            }
            var p0 = fs[0].GetProperty("properties");
            var catId = p0.GetProperty("categories")[0].Str("id");
            if (obs.Count == 0 || catId is null || !Categories.All.Contains(catId))
            {
                skipped++;
                continue;
            }
            obs = [.. obs.OrderBy(o => o.At)]; // stable, like JS Array.prototype.sort: equal timestamps keep feed order
            var last = obs[^1];
            var sources = new Dictionary<string, SourceLink>(StringComparer.Ordinal);
            foreach (var f in fs)
                if (f.GetProperty("properties").Opt("sources") is { ValueKind: JsonValueKind.Array } srcs)
                    foreach (var s in srcs.EnumerateArray())
                    {
                        var sid = s.Str("id");
                        var url = SafeUrl(s.Str("url"));
                        if (sid is not null && url is not null && !sources.ContainsKey(sid)) sources[sid] = new SourceLink(sid, sid, url);
                    }
            var closed = Time.Parse(p0.Str("closed"));
            events.Add(new CanonicalEvent
            {
                Id = $"eonet:{id}",
                Provider = Provider,
                ProviderId = id,
                Category = catId,
                Title = p0.Str("title")!,
                Geometry = last.Geometry,
                ObservedAt = last.At,
                FetchedAt = fetched,
                ValidFrom = obs[0].At,
                ValidTo = closed,
                Magnitude = last.Magnitude,
                Unit = last.Unit,
                SourceUrl = $"https://eonet.gsfc.nasa.gov/api/v3/events/{Uri.EscapeDataString(id)}",
                Quality = closed is null ? "open" : "closed",
                Sources = [.. sources.Values],
                Observations = obs,
                RawMetadata = new JsonObject
                {
                    ["description"] = p0.Str("description"),
                    ["categories"] = JsonNode.Parse(p0.GetProperty("categories").GetRawText()),
                    ["observationCount"] = obs.Count,
                    ["payloadRef"] = $"eonet:{id}",
                },
            });
        }
        return new ParseResult(Provider, events, null, 0, 0, skipped, [.. invalid.Distinct()]);
    }

    private static DateTimeOffset? FeatureDate(JsonElement p)
    {
        if (p.Str("date") is { } d) return Time.Parse(d);
        if (p.Opt("geometryDates") is { ValueKind: JsonValueKind.Array } gd && gd.GetArrayLength() > 0) return Time.Parse(gd[gd.GetArrayLength() - 1].GetString());
        return null;
    }

    private static string? SafeUrl(string? u) =>
        u is not null && Uri.TryCreate(u, UriKind.Absolute, out var x) && (x.Scheme == Uri.UriSchemeHttps || x.Scheme == Uri.UriSchemeHttp) ? x.AbsoluteUri : null;

}
