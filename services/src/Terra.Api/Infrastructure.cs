using Microsoft.AspNetCore.OutputCaching;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Npgsql;
using Terra.Core.Ingestion;

namespace Terra.Api;

/// <summary>SignalR hub: the server only pushes invalidation notices; clients refetch through the REST API (Build Guide §08).</summary>
public sealed class EventsHub : Hub;

/// <summary>Payload of the "eventsChanged" message. Ids are capped; when truncated, clients should refetch their whole view.</summary>
public sealed record EventsChanged(string Provider, int Count, IReadOnlyList<string> Ids, bool Truncated);

public sealed class SignalRNotifier(IHubContext<EventsHub> hub, IOutputCacheStore cache) : IEventNotifier
{
    public const int MaxIds = 500;

    public async Task EventsChangedAsync(string provider, IReadOnlyList<string> ids, CancellationToken ct)
    {
        await cache.EvictByTagAsync("events", ct); // cached /api responses must not outlive the data they show
        await hub.Clients.All.SendAsync("eventsChanged", new EventsChanged(provider, ids.Count, [.. ids.Take(MaxIds)], ids.Count > MaxIds), ct);
    }
}

public sealed class DatabaseHealthCheck(NpgsqlDataSource db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            await using var cmd = db.CreateCommand("SELECT postgis_lib_version()");
            var v = await cmd.ExecuteScalarAsync(ct);
            return HealthCheckResult.Healthy($"PostGIS {v}");
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("database unreachable", ex);
        }
    }
}
