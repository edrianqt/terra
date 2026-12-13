using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using NetTopologySuite.Geometries;
using Npgsql;
using NpgsqlTypes;
using Terra.Core.Domain;
using Terra.Core.Providers;

namespace Terra.Core.Persistence;

public sealed record UpsertOutcome(int Staged, int Inserted, int Updated, int Unchanged, int ObservationsAdded, IReadOnlyList<string> ChangedIds);

/// <summary>Transactional, idempotent bulk writes. One provider at a time (advisory lock), all-or-nothing per run.</summary>
public sealed class EventStore(NpgsqlDataSource db, TimeProvider clock)
{
    private const string EventCols =
        "id, provider, provider_id, category, title, geometry, anchor, observed_at, updated_at, fetched_at, valid_from, valid_to, " +
        "magnitude, unit, depth_km, source_url, quality, sources, raw_metadata, content_hash";

    public async Task<UpsertOutcome> UpsertAsync(ParseResult parsed, CancellationToken ct = default)
    {
        var now = TerraJson.Seconds(clock.GetUtcNow());
        await using var conn = await db.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);

        // Serialise writers per provider so overlapping runs (scheduler + manual replay) cannot interleave.
        await Exec(conn, tx, "SELECT pg_advisory_xact_lock(hashtext('terra:ingest:' || @p))", ct, ("p", parsed.Provider));

        await Exec(conn, tx, """
            CREATE TEMP TABLE stage_events (id text, provider text, provider_id text, category text, title text, geometry geometry, anchor geometry,
              observed_at timestamptz, updated_at timestamptz, fetched_at timestamptz, valid_from timestamptz, valid_to timestamptz, magnitude double precision,
              unit text, depth_km double precision, source_url text, quality text, sources jsonb, raw_metadata jsonb, content_hash text) ON COMMIT DROP;
            CREATE TEMP TABLE stage_obs (event_id text, observed_at timestamptz, geometry geometry, magnitude double precision, unit text, attributes jsonb, observation_key text) ON COMMIT DROP;
            """, ct);

        await using (var w = await conn.BeginBinaryImportAsync($"COPY stage_events ({EventCols}) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var e in parsed.Events)
            {
                await w.StartRowAsync(ct);
                await w.WriteAsync(e.Id, NpgsqlDbType.Text, ct);
                await w.WriteAsync(e.Provider, NpgsqlDbType.Text, ct);
                await w.WriteAsync(e.ProviderId, NpgsqlDbType.Text, ct);
                await w.WriteAsync(e.Category, NpgsqlDbType.Text, ct);
                await w.WriteAsync(e.Title, NpgsqlDbType.Text, ct);
                await w.WriteAsync(e.Geometry, NpgsqlDbType.Geometry, ct);
                await w.WriteAsync((Geometry)EventAnchor.Of(e.Geometry), NpgsqlDbType.Geometry, ct);
                await w.WriteAsync(e.ObservedAt, NpgsqlDbType.TimestampTz, ct);
                await WriteNullable(w, e.UpdatedAt, NpgsqlDbType.TimestampTz, ct);
                await w.WriteAsync(e.FetchedAt, NpgsqlDbType.TimestampTz, ct);
                await WriteNullable(w, e.ValidFrom, NpgsqlDbType.TimestampTz, ct);
                await WriteNullable(w, e.ValidTo, NpgsqlDbType.TimestampTz, ct);
                await WriteNullable(w, e.Magnitude, NpgsqlDbType.Double, ct);
                await WriteNullable(w, e.Unit, NpgsqlDbType.Text, ct);
                await WriteNullable(w, e.DepthKm, NpgsqlDbType.Double, ct);
                await WriteNullable(w, e.SourceUrl, NpgsqlDbType.Text, ct);
                await WriteNullable(w, e.Quality, NpgsqlDbType.Text, ct);
                await w.WriteAsync(JsonSerializer.Serialize(e.Sources, TerraJson.Options), NpgsqlDbType.Jsonb, ct);
                await w.WriteAsync(e.RawMetadata.ToJsonString(), NpgsqlDbType.Jsonb, ct);
                await w.WriteAsync(ContentHash(e), NpgsqlDbType.Text, ct);
            }
            await w.CompleteAsync(ct);
        }

        await using (var w = await conn.BeginBinaryImportAsync("COPY stage_obs (event_id, observed_at, geometry, magnitude, unit, attributes, observation_key) FROM STDIN (FORMAT BINARY)", ct))
        {
            foreach (var e in parsed.Events)
                foreach (var o in ObservationsOf(e))
                {
                    await w.StartRowAsync(ct);
                    await w.WriteAsync(e.Id, NpgsqlDbType.Text, ct);
                    await w.WriteAsync(o.At, NpgsqlDbType.TimestampTz, ct);
                    await w.WriteAsync(o.Geometry, NpgsqlDbType.Geometry, ct);
                    await WriteNullable(w, o.Magnitude, NpgsqlDbType.Double, ct);
                    await WriteNullable(w, o.Unit, NpgsqlDbType.Text, ct);
                    await w.WriteAsync(o.Attributes, NpgsqlDbType.Jsonb, ct);
                    await w.WriteAsync(o.Key, NpgsqlDbType.Text, ct);
                }
            await w.CompleteAsync(ct);
        }

        // Insert new events; update only when content changed AND the incoming record is not older than the stored one
        // (USGS: `updated`; EONET: latest observation time, and a closed event is not reopened by a snapshot of the same age).
        var inserted = new List<string>();
        var updated = new List<string>();
        await using (var cmd = new NpgsqlCommand($"""
            INSERT INTO events AS e ({EventCols}, revision, first_seen_at, last_seen_at, changed_at)
            SELECT {EventCols}, 1, @now, @now, @now FROM stage_events
            ON CONFLICT (provider, provider_id) DO UPDATE SET
              category = excluded.category, title = excluded.title, geometry = excluded.geometry, anchor = excluded.anchor,
              observed_at = excluded.observed_at, updated_at = excluded.updated_at, fetched_at = excluded.fetched_at,
              valid_from = excluded.valid_from, valid_to = excluded.valid_to, magnitude = excluded.magnitude, unit = excluded.unit,
              depth_km = excluded.depth_km, source_url = excluded.source_url, quality = excluded.quality, sources = excluded.sources,
              raw_metadata = excluded.raw_metadata, content_hash = excluded.content_hash,
              revision = e.revision + 1, last_seen_at = @now, changed_at = @now
            WHERE e.content_hash <> excluded.content_hash
              AND CASE WHEN excluded.updated_at IS NOT NULL AND e.updated_at IS NOT NULL THEN excluded.updated_at >= e.updated_at
                       ELSE excluded.observed_at >= e.observed_at
                            AND NOT (e.valid_to IS NOT NULL AND excluded.valid_to IS NULL AND excluded.observed_at = e.observed_at) END
            RETURNING e.id, (xmax = 0) AS inserted
            """, conn, tx))
        {
            cmd.Parameters.AddWithValue("now", now);
            await using var r = await cmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct)) (r.GetBoolean(1) ? inserted : updated).Add(r.GetString(0));
        }

        await Exec(conn, tx, "UPDATE events e SET last_seen_at = @now, fetched_at = s.fetched_at FROM stage_events s WHERE e.id = s.id AND e.last_seen_at < @now", ct, ("now", now));

        var obsEvents = new HashSet<string>(StringComparer.Ordinal);
        var obsAdded = 0;
        await using (var cmd = new NpgsqlCommand("""
            INSERT INTO event_observations (event_id, observed_at, geometry, magnitude, unit, attributes, observation_key)
            SELECT s.event_id, s.observed_at, s.geometry, s.magnitude, s.unit, s.attributes, s.observation_key
            FROM stage_obs s JOIN events e ON e.id = s.event_id
            ON CONFLICT (event_id, observation_key) DO NOTHING
            RETURNING event_id
            """, conn, tx))
        {
            await using var r = await cmd.ExecuteReaderAsync(ct);
            while (await r.ReadAsync(ct))
            {
                obsAdded++;
                obsEvents.Add(r.GetString(0));
            }
        }

        await tx.CommitAsync(ct);
        var changed = inserted.Concat(updated).Concat(obsEvents).Distinct(StringComparer.Ordinal).ToList();
        var staged = parsed.Events.Count;
        return new UpsertOutcome(staged, inserted.Count, updated.Count, staged - inserted.Count - updated.Count, obsAdded, changed);
    }

    private sealed record ObsRow(DateTimeOffset At, Geometry Geometry, double? Magnitude, string? Unit, string Attributes, string Key);

    /// <summary>EONET: each provider observation. USGS: one row per revision (origin, magnitude, depth, status as published).</summary>
    private static IEnumerable<ObsRow> ObservationsOf(CanonicalEvent e)
    {
        if (e.Observations.Count > 0)
        {
            foreach (var o in e.Observations)
                yield return Obs(o.At, o.Geometry, o.Magnitude, o.Unit, new JsonObject());
        }
        else if (e.Provider == UsgsAdapter.Provider)
        {
            yield return Obs(e.UpdatedAt ?? e.ObservedAt, e.Geometry, e.Magnitude, e.Unit, new JsonObject
            {
                ["kind"] = "revision",
                ["originTime"] = TerraJson.Iso(e.ObservedAt),
                ["depthKm"] = e.DepthKm,
                ["status"] = e.Quality,
            });
        }
    }

    private static ObsRow Obs(DateTimeOffset at, Geometry g, double? mag, string? unit, JsonObject attrs)
    {
        var attributes = attrs.ToJsonString();
        var key = Sha($"{TerraJson.Iso(at)}|{Convert.ToHexString(g.AsBinary())}|{mag?.ToString("R", System.Globalization.CultureInfo.InvariantCulture)}|{unit}|{attributes}");
        return new ObsRow(at, g, mag, unit, attributes, key);
    }

    /// <summary>Hash of every provider-derived field. fetchedAt is excluded, so re-fetching identical data changes nothing.</summary>
    public static string ContentHash(CanonicalEvent e) => Sha(JsonSerializer.Serialize(e with { FetchedAt = DateTimeOffset.UnixEpoch, Observations = [] }, TerraJson.Options));

    private static string Sha(string s) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(s)));

    private static Task WriteNullable<T>(NpgsqlBinaryImporter w, T? v, NpgsqlDbType t, CancellationToken ct) where T : struct =>
        v is { } x ? w.WriteAsync(x, t, ct) : w.WriteNullAsync(ct);

    private static Task WriteNullable(NpgsqlBinaryImporter w, string? v, NpgsqlDbType t, CancellationToken ct) =>
        v is not null ? w.WriteAsync(v, t, ct) : w.WriteNullAsync(ct);

    internal static async Task Exec(NpgsqlConnection conn, NpgsqlTransaction? tx, string sql, CancellationToken ct, params (string, object)[] ps)
    {
        await using var cmd = new NpgsqlCommand(sql, conn, tx);
        foreach (var (n, v) in ps) cmd.Parameters.AddWithValue(n, v);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
