using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using NetTopologySuite.Geometries;
using Npgsql;
using Terra.Core.Domain;

namespace Terra.Core.Persistence;

/// <summary>Validated, bounded /api/events query (same parameters as the Next.js route and packages/contracts EventsQuery).</summary>
public sealed record EventsQuery(
    double[]? BBox, DateTimeOffset From, DateTimeOffset To, IReadOnlyList<string>? Categories, double? MinMagnitude, (DateTimeOffset At, string Id)? After, int Limit)
{
    public const int MaxLimit = 10_000;
    public const int DefaultLimit = 5_000;
    public static readonly TimeSpan MaxSpan = TimeSpan.FromDays(366);
    public static readonly TimeSpan DefaultSpan = TimeSpan.FromHours(24);

    /// <summary>Parses query-string values. Returns the problems instead of throwing; empty list = valid.</summary>
    public static (EventsQuery? Query, List<string> Problems) Parse(string? bbox, string? from, string? to, string? category, string? minMagnitude, string? cursor, string? limit, DateTimeOffset now)
    {
        var problems = new List<string>();
        double[]? box = null;
        if (!string.IsNullOrEmpty(bbox))
        {
            var parts = bbox.Split(',');
            if (parts.Length != 4 || !parts.All(p => double.TryParse(p, NumberStyles.Float, CultureInfo.InvariantCulture, out _)))
                problems.Add("bbox: expected west,south,east,north");
            else
            {
                box = [.. parts.Select(p => double.Parse(p, CultureInfo.InvariantCulture))];
                if (box.Any(v => !double.IsFinite(v)) || box[0] is < -180 or > 180 || box[2] is < -180 or > 180 || box[1] is < -90 or > 90 || box[3] is < -90 or > 90 || box[1] > box[3])
                    problems.Add("bbox: out of range");
            }
        }
        var f = ParseTime(from, "from", problems) ?? now - DefaultSpan;
        var t = ParseTime(to, "to", problems) ?? now;
        if (f > t) problems.Add("from: must not be after to");
        if (t - f > MaxSpan) problems.Add($"from/to: window longer than {MaxSpan.TotalDays:0} days");

        List<string>? cats = null;
        if (!string.IsNullOrEmpty(category))
        {
            cats = [.. category.Split(',', StringSplitOptions.RemoveEmptyEntries)];
            var bad = cats.Where(c => !Domain.Categories.All.Contains(c)).ToList();
            if (bad.Count > 0) problems.Add($"category: unknown {string.Join(", ", bad)}");
        }
        double? minMag = null;
        if (!string.IsNullOrEmpty(minMagnitude))
        {
            if (!double.TryParse(minMagnitude, NumberStyles.Float, CultureInfo.InvariantCulture, out var m) || m < -2 || m > 10) problems.Add("minMagnitude: expected -2..10");
            else minMag = m;
        }
        var lim = DefaultLimit;
        if (!string.IsNullOrEmpty(limit) && (!int.TryParse(limit, NumberStyles.None, CultureInfo.InvariantCulture, out lim) || lim < 1 || lim > MaxLimit))
            problems.Add($"limit: expected 1..{MaxLimit}");
        (DateTimeOffset, string)? after = null;
        if (!string.IsNullOrEmpty(cursor))
        {
            after = DecodeCursor(cursor);
            if (after is null) problems.Add("cursor: invalid");
        }
        return problems.Count > 0 ? (null, problems) : (new EventsQuery(box, f, t, cats, minMag, after, lim), problems);
    }

    private static DateTimeOffset? ParseTime(string? s, string name, List<string> problems)
    {
        if (string.IsNullOrEmpty(s)) return null;
        // Contract: UTC ISO 8601 with Z (no offsets).
        if (!s.EndsWith('Z') || !DateTimeOffset.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var d))
        {
            problems.Add($"{name}: expected UTC ISO 8601 ending in Z");
            return null;
        }
        return d;
    }

    /// <summary>Opaque keyset cursor: base64url("unixSeconds|id"), ≤ 64 chars for ids up to ~34 chars.</summary>
    public static string EncodeCursor(DateTimeOffset at, string id) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes($"{at.ToUnixTimeSeconds()}|{id}")).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public static (DateTimeOffset, string)? DecodeCursor(string c)
    {
        if (c.Length > 128) return null;
        try
        {
            var b64 = c.Replace('-', '+').Replace('_', '/');
            b64 = b64.PadRight(b64.Length + (4 - b64.Length % 4) % 4, '=');
            var s = Encoding.UTF8.GetString(Convert.FromBase64String(b64));
            var i = s.IndexOf('|');
            return i > 0 && long.TryParse(s[..i], NumberStyles.None, CultureInfo.InvariantCulture, out var secs) && s.Length > i + 1
                ? (DateTimeOffset.FromUnixTimeSeconds(secs), s[(i + 1)..])
                : null;
        }
        catch (FormatException)
        {
            return null;
        }
    }
}

public sealed record EventPage(IReadOnlyList<CanonicalEvent> Events, string? NextCursor, IReadOnlyDictionary<string, int> CountsByProvider);

/// <summary>Bucket label is local to the requested time zone: "2026-12-12" (day) or "2026-12-12T08:00" (hour).</summary>
public sealed record CountBucket(string Bucket, string Category, int Count);

public sealed class EventQueries(NpgsqlDataSource db)
{
    private const string Cols = "id, provider, provider_id, category, title, geometry, observed_at, updated_at, fetched_at, valid_from, valid_to, magnitude, unit, depth_km, source_url, quality, sources, raw_metadata";

    /// <summary>Same semantics as the Next.js API: point events by observedAt; EONET events as intervals [validFrom, validTo or open];
    /// minMagnitude applies to earthquakes only; bbox tests the anchor point; newest first, then id.</summary>
    public async Task<EventPage> ListAsync(EventsQuery q, CancellationToken ct = default)
    {
        var (where, ps) = Where(q);
        var sql = $"SELECT {Cols} FROM events WHERE {where} ORDER BY observed_at DESC, id ASC LIMIT @limit";
        await using var cmd = db.CreateCommand(sql);
        foreach (var p in ps) cmd.Parameters.Add(p);
        cmd.Parameters.AddWithValue("limit", q.Limit + 1);
        var list = new List<CanonicalEvent>(Math.Min(q.Limit + 1, 2048));
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct)) list.Add(Read(r));
        string? next = null;
        if (list.Count > q.Limit)
        {
            list.RemoveAt(list.Count - 1);
            next = EventsQuery.EncodeCursor(list[^1].ObservedAt, list[^1].Id);
        }
        var counts = list.GroupBy(e => e.Provider).ToDictionary(g => g.Key, g => g.Count());
        return new EventPage(list, next, counts);
    }

    public async Task<CanonicalEvent?> GetAsync(string id, CancellationToken ct = default)
    {
        await using var cmd = db.CreateCommand($"SELECT {Cols} FROM events WHERE id = @id");
        cmd.Parameters.AddWithValue("id", id);
        CanonicalEvent? ev;
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await r.ReadAsync(ct)) return null;
            ev = Read(r);
        }
        // EONET observations keep the provider history; USGS rows are revisions and stay out of `observations`
        // (the contract's observations are provider observations), exposed under rawMetadata.revisions instead.
        await using var oc = db.CreateCommand("SELECT observed_at, geometry, magnitude, unit, attributes FROM event_observations WHERE event_id = @id ORDER BY observed_at, id");
        oc.Parameters.AddWithValue("id", id);
        var obs = new List<Observation>();
        var revisions = new JsonArray();
        await using (var r = await oc.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct))
            {
                var at = TerraJson.Seconds(r.GetFieldValue<DateTimeOffset>(0));
                var g = r.GetFieldValue<Geometry>(1);
                double? mag = r.IsDBNull(2) ? null : r.GetDouble(2);
                string? unit = r.IsDBNull(3) ? null : r.GetString(3);
                var attrs = JsonNode.Parse(r.GetString(4))!.AsObject();
                if (attrs["kind"]?.GetValue<string>() == "revision")
                {
                    attrs["at"] = TerraJson.Iso(at);
                    attrs["magnitude"] = mag;
                    attrs["unit"] = unit;
                    revisions.Add(attrs);
                }
                else obs.Add(new Observation(at, g, mag, unit));
            }
        var meta = (JsonObject)ev.RawMetadata.DeepClone();
        if (revisions.Count > 0) meta["revisions"] = revisions;
        return ev with { Observations = obs, RawMetadata = meta };
    }

    /// <summary>Aggregate counts per bucket and category (Build Guide §08 /api/analytics).</summary>
    public async Task<IReadOnlyList<CountBucket>> CountsAsync(EventsQuery q, string bucket, string timeZone, CancellationToken ct = default)
    {
        var (where, ps) = Where(q with { After = null });
        // Point events bucket by observedAt; interval events bucket by start (validFrom), clipped to the window start.
        var sql = $"""
            SELECT date_trunc(@bucket, GREATEST(COALESCE(valid_from, observed_at), @from) AT TIME ZONE @tz) AS b, category, count(*)::int
            FROM events WHERE {where} GROUP BY 1, 2 ORDER BY 1, 2
            """;
        await using var cmd = db.CreateCommand(sql);
        foreach (var p in ps) cmd.Parameters.Add(p);
        cmd.Parameters.AddWithValue("bucket", bucket);
        cmd.Parameters.AddWithValue("tz", timeZone);
        var list = new List<CountBucket>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct))
            list.Add(new CountBucket(r.GetDateTime(0).ToString(bucket == "hour" ? "yyyy-MM-dd'T'HH:00" : "yyyy-MM-dd", CultureInfo.InvariantCulture), r.GetString(1), r.GetInt32(2)));
        return list;
    }

    private static (string, List<NpgsqlParameter>) Where(EventsQuery q)
    {
        var w = new List<string>();
        var ps = new List<NpgsqlParameter> { new("from", q.From), new("to", q.To) };
        w.Add("""
            CASE WHEN provider = 'eonet'
                 THEN COALESCE(valid_from, observed_at) <= @to AND COALESCE(valid_to, 'infinity'::timestamptz) >= @from
                 ELSE observed_at BETWEEN @from AND @to END
            """);
        if (q.Categories is { Count: > 0 })
        {
            w.Add("category = ANY(@cats)");
            ps.Add(new NpgsqlParameter("cats", q.Categories.ToArray()));
        }
        if (q.MinMagnitude is { } m)
        {
            w.Add("(category <> 'earthquakes' OR magnitude >= @minmag)");
            ps.Add(new NpgsqlParameter("minmag", m));
        }
        if (q.BBox is { } b)
        {
            ps.Add(new NpgsqlParameter("w", b[0]));
            ps.Add(new NpgsqlParameter("s", b[1]));
            ps.Add(new NpgsqlParameter("e", b[2]));
            ps.Add(new NpgsqlParameter("n", b[3]));
            w.Add(b[0] <= b[2]
                ? "anchor && ST_MakeEnvelope(@w, @s, @e, @n, 4326)"
                : "(anchor && ST_MakeEnvelope(@w, @s, 180, @n, 4326) OR anchor && ST_MakeEnvelope(-180, @s, @e, @n, 4326))");
        }
        if (q.After is { } a)
        {
            w.Add("(observed_at < @afterAt OR (observed_at = @afterAt AND id > @afterId))");
            ps.Add(new NpgsqlParameter("afterAt", a.At));
            ps.Add(new NpgsqlParameter("afterId", a.Id));
        }
        return (string.Join(" AND ", w), ps);
    }

    private static CanonicalEvent Read(NpgsqlDataReader r) => new()
    {
        Id = r.GetString(0),
        Provider = r.GetString(1),
        ProviderId = r.GetString(2),
        Category = r.GetString(3),
        Title = r.GetString(4),
        Geometry = r.GetFieldValue<Geometry>(5),
        ObservedAt = r.GetFieldValue<DateTimeOffset>(6),
        UpdatedAt = r.IsDBNull(7) ? null : r.GetFieldValue<DateTimeOffset>(7),
        FetchedAt = r.GetFieldValue<DateTimeOffset>(8),
        ValidFrom = r.IsDBNull(9) ? null : r.GetFieldValue<DateTimeOffset>(9),
        ValidTo = r.IsDBNull(10) ? null : r.GetFieldValue<DateTimeOffset>(10),
        Magnitude = r.IsDBNull(11) ? null : r.GetDouble(11),
        Unit = r.IsDBNull(12) ? null : r.GetString(12),
        DepthKm = r.IsDBNull(13) ? null : r.GetDouble(13),
        SourceUrl = r.IsDBNull(14) ? null : r.GetString(14),
        Quality = r.IsDBNull(15) ? null : r.GetString(15),
        Sources = JsonSerializer.Deserialize<List<SourceLink>>(r.GetString(16), TerraJson.Options) ?? [],
        RawMetadata = JsonNode.Parse(r.GetString(17))!.AsObject(),
    };
}
