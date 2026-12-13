using System.Text.Json;
using System.Text.Json.Nodes;
using Terra.Core.Domain;

namespace Terra.Core.Providers;

/// <summary>USGS earthquake summary feeds → canonical events. Same rules as apps/web/lib/server/providers/usgs.ts:
/// duplicates resolve to the latest `updated`; only type "earthquake" is kept (others counted as excluded).</summary>
public static class UsgsAdapter
{
    public const string Provider = "usgs";
    public const string DayFeed = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson";
    public const string WeekFeed = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson";
    public const string MonthFeed = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson";

    public static ParseResult Parse(JsonDocument doc, DateTimeOffset fetchedAt)
    {
        var root = doc.RootElement;
        if (root.Str("type") != "FeatureCollection") throw new ProviderPayloadException(Provider, "not a FeatureCollection");
        var meta = root.Req("metadata", JsonValueKind.Object, Provider);
        var generated = meta.Long("generated") ?? throw new ProviderPayloadException(Provider, "metadata.generated missing");
        var features = root.Req("features", JsonValueKind.Array, Provider);

        var latest = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        var considered = 0;
        var invalid = new List<string>();
        foreach (var f in features.EnumerateArray())
        {
            var id = f.Str("id");
            if (id is null || f.Opt("properties") is not { ValueKind: JsonValueKind.Object } p || p.Long("time") is null)
            {
                invalid.Add(id ?? "(no id)");
                continue;
            }
            considered++;
            if (!latest.TryGetValue(id, out var prev) || (p.Long("updated") ?? 0) >= (prev.GetProperty("properties").Long("updated") ?? 0))
                latest[id] = f;
        }

        var events = new List<CanonicalEvent>(latest.Count);
        var excluded = 0;
        foreach (var f in latest.Values)
        {
            var p = f.GetProperty("properties");
            if (p.Str("type") != "earthquake")
            {
                excluded++;
                continue;
            }
            var ev = Normalize(f, fetchedAt);
            if (ev is null) invalid.Add(f.Str("id")!);
            else events.Add(ev);
        }
        return new ParseResult(Provider, events, Time.FromMs(generated), excluded, considered - latest.Count, 0, invalid);
    }

    public static CanonicalEvent? Normalize(JsonElement f, DateTimeOffset fetchedAt)
    {
        var id = f.Str("id")!;
        var p = f.GetProperty("properties");
        if (f.Opt("geometry") is not { } g || g.Str("type") != "Point" || g.Opt("coordinates") is not { ValueKind: JsonValueKind.Array } c || c.GetArrayLength() < 2) return null;
        var point = Geo.Parse(g);
        if (point is null) return null;
        var url = p.Str("url");
        if (url is null || !Uri.TryCreate(url, UriKind.Absolute, out _)) return null;
        double? depth = c.GetArrayLength() > 2 && c[2].ValueKind == JsonValueKind.Number ? c[2].GetDouble() : null;
        var updated = p.Long("updated");
        return new CanonicalEvent
        {
            Id = $"usgs:{id}",
            Provider = Provider,
            ProviderId = id,
            Category = "earthquakes",
            Title = p.Str("title") ?? "",
            Geometry = point,
            ObservedAt = Time.FromMs(p.Long("time")!.Value),
            UpdatedAt = updated is null ? null : Time.FromMs(updated.Value),
            FetchedAt = TerraJson.Seconds(fetchedAt),
            Magnitude = p.Num("mag"),
            Unit = p.Str("magType"),
            DepthKm = depth,
            SourceUrl = url,
            Quality = p.Str("status"),
            Sources = [new SourceLink("USGS", "USGS event page", url)],
            RawMetadata = new JsonObject
            {
                ["place"] = p.Str("place"),
                ["type"] = p.Str("type"),
                ["net"] = p.Str("net"),
                ["code"] = p.Str("code"),
                ["ids"] = p.Str("ids"),
                ["sig"] = p.Num("sig"),
                ["tsunami"] = p.Num("tsunami"),
                ["alert"] = p.Str("alert"),
                ["felt"] = p.Num("felt"),
                ["mmi"] = p.Num("mmi"),
                ["detail"] = p.Str("detail"),
                ["payloadRef"] = $"usgs:feature:{id}",
            },
        };
    }
}
