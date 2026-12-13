using System.Globalization;
using System.Text.Json;
using NetTopologySuite.Geometries;
using Terra.Core.Domain;

namespace Terra.Core.Providers;

/// <summary>Result of validating and normalising one provider payload.</summary>
public sealed record ParseResult(
    string Provider,
    IReadOnlyList<CanonicalEvent> Events,
    DateTimeOffset? SourceUpdatedAt,
    int Excluded,
    int Duplicates,
    int Skipped,
    IReadOnlyList<string> Invalid);

/// <summary>Payload failed validation as a whole (wrong shape). Nothing from it may be written.</summary>
public sealed class ProviderPayloadException(string provider, string message) : Exception($"{provider}: {message}")
{
    public string Provider { get; } = provider;
}

internal static class Json
{
    public static JsonElement Req(this JsonElement e, string name, JsonValueKind kind, string provider)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out var v) || v.ValueKind != kind)
            throw new ProviderPayloadException(provider, $"'{name}' missing or not {kind}");
        return v;
    }

    public static JsonElement? Opt(this JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined) ? v : null;

    public static string? Str(this JsonElement e, string name) => e.Opt(name) is { ValueKind: JsonValueKind.String } v ? v.GetString() : null;
    public static double? Num(this JsonElement e, string name) => e.Opt(name) is { ValueKind: JsonValueKind.Number } v ? v.GetDouble() : null;
    public static long? Long(this JsonElement e, string name) => e.Opt(name) is { ValueKind: JsonValueKind.Number } v && v.TryGetInt64(out var l) ? l : null;
}

internal static class Geo
{
    public static bool ValidPos(double lon, double lat) => lon is >= -180 and <= 180 && lat is >= -90 and <= 90 && double.IsFinite(lon) && double.IsFinite(lat);

    /// <summary>Parses a GeoJSON Point/LineString/Polygon (2D). Returns null if malformed or any position is out of range:
    /// impossible coordinates are rejected, never corrected (D-012).</summary>
    public static Geometry? Parse(JsonElement g)
    {
        if (g.ValueKind != JsonValueKind.Object) return null;
        var type = g.Str("type");
        if (g.Opt("coordinates") is not { } c) return null;
        var f = TerraJson.Factory;
        try
        {
            switch (type)
            {
                case "Point":
                    var p = Pos(c);
                    return p is null ? null : f.CreatePoint(p);
                case "LineString":
                    var line = Line(c);
                    return line is null || line.Length < 2 ? null : f.CreateLineString(line);
                case "Polygon":
                    if (c.ValueKind != JsonValueKind.Array || c.GetArrayLength() == 0) return null;
                    var rings = new List<LinearRing>();
                    foreach (var r in c.EnumerateArray())
                    {
                        var pts = Line(r);
                        if (pts is null || pts.Length < 4) return null;
                        rings.Add(f.CreateLinearRing(pts));
                    }
                    return f.CreatePolygon(rings[0], [.. rings.Skip(1)]);
                default:
                    return null;
            }
        }
        catch (ArgumentException)
        {
            return null; // e.g. unclosed ring
        }
    }

    private static Coordinate? Pos(JsonElement c)
    {
        if (c.ValueKind != JsonValueKind.Array || c.GetArrayLength() < 2) return null;
        var lon = c[0];
        var lat = c[1];
        if (lon.ValueKind != JsonValueKind.Number || lat.ValueKind != JsonValueKind.Number) return null;
        var x = lon.GetDouble();
        var y = lat.GetDouble();
        return ValidPos(x, y) ? new Coordinate(x, y) : null;
    }

    private static Coordinate[]? Line(JsonElement c)
    {
        if (c.ValueKind != JsonValueKind.Array) return null;
        var list = new List<Coordinate>(c.GetArrayLength());
        foreach (var p in c.EnumerateArray())
        {
            var pos = Pos(p);
            if (pos is null) return null;
            list.Add(pos);
        }
        return [.. list];
    }
}

internal static class Time
{
    public static DateTimeOffset FromMs(long ms) => TerraJson.Seconds(DateTimeOffset.FromUnixTimeMilliseconds(ms));

    /// <summary>EONET dates: ISO with Z, or "YYYY-MM-DD HH:MM:SS" meaning UTC.</summary>
    public static DateTimeOffset? Parse(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var t = s.Contains('T') ? s : s.Replace(' ', 'T') + "Z";
        return DateTimeOffset.TryParse(t, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d)
            ? TerraJson.Seconds(d)
            : null;
    }
}
