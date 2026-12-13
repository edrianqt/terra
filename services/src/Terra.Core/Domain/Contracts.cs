using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using NetTopologySuite.Geometries;
using NetTopologySuite.IO.Converters;

namespace Terra.Core.Domain;

/// <summary>Canonical TERRA event (Build Guide §08, mirrors packages/contracts CanonicalEvent).</summary>
public sealed record CanonicalEvent
{
    public required string Id { get; init; }
    public required string Provider { get; init; }
    public required string ProviderId { get; init; }
    public required string Category { get; init; }
    public required string Title { get; init; }
    public required Geometry Geometry { get; init; }
    public required DateTimeOffset ObservedAt { get; init; }
    public DateTimeOffset? UpdatedAt { get; init; }
    public required DateTimeOffset FetchedAt { get; init; }
    public DateTimeOffset? ValidFrom { get; init; }
    public DateTimeOffset? ValidTo { get; init; }
    public double? Magnitude { get; init; }
    public string? Unit { get; init; }
    public double? DepthKm { get; init; }
    public string? SourceUrl { get; init; }
    public string? Quality { get; init; }
    public IReadOnlyList<SourceLink> Sources { get; init; } = [];
    public IReadOnlyList<Observation> Observations { get; init; } = [];
    public JsonObject RawMetadata { get; init; } = new();
}

public sealed record SourceLink(string Id, string Label, string Url);

public sealed record Observation(DateTimeOffset At, Geometry Geometry, double? Magnitude, string? Unit);

public sealed record Warning(string Provider, string Code, string Message);

public sealed record ProviderStatus(string Provider, bool Ok, int Count, DateTimeOffset? FetchedAt, DateTimeOffset? SourceUpdatedAt, bool Stale, string? Error);

/// <summary>§08 envelope: data + fetchedAt, sourceUpdatedAt, stale, nextCursor, warnings (+ providers).</summary>
public sealed record Envelope<T>(T Data, DateTimeOffset FetchedAt, DateTimeOffset? SourceUpdatedAt, bool Stale, string? NextCursor, IReadOnlyList<Warning> Warnings)
{
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyList<ProviderStatus>? Providers { get; init; }
}

public static class Categories
{
    /// <summary>Top-level categories accepted by the contract (EONET sub-categories stay in rawMetadata).</summary>
    public static readonly HashSet<string> All = new(StringComparer.Ordinal)
    {
        "earthquakes", "wildfires", "severeStorms", "volcanoes", "seaLakeIce", "floods", "drought",
        "dustHaze", "landslides", "manmade", "snow", "tempExtremes", "waterColor",
    };
}

/// <summary>JSON settings shared by the API and tests: camelCase, GeoJSON geometries, UTC second-precision timestamps.</summary>
public static class TerraJson
{
    public static readonly GeometryFactory Factory = new(new PrecisionModel(), 4326);

    public static JsonSerializerOptions Options { get; } = Configure(new JsonSerializerOptions(JsonSerializerDefaults.Web));

    public static JsonSerializerOptions Configure(JsonSerializerOptions o)
    {
        o.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
        o.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
        o.NumberHandling = JsonNumberHandling.Strict;
        if (!o.Converters.Any(c => c is GeoJsonConverterFactory)) o.Converters.Add(new GeoJsonConverterFactory(Factory));
        if (!o.Converters.Any(c => c is UtcSecondsConverter)) o.Converters.Add(new UtcSecondsConverter());
        return o;
    }

    public static string Iso(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    /// <summary>Truncates to whole seconds (the contract's timestamps carry no fractional part).</summary>
    public static DateTimeOffset Seconds(DateTimeOffset t) => new(t.UtcTicks - t.UtcTicks % TimeSpan.TicksPerSecond, TimeSpan.Zero);
}

public sealed class UtcSecondsConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        DateTimeOffset.Parse(reader.GetString()!, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

    public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) => writer.WriteStringValue(TerraJson.Iso(value));
}
