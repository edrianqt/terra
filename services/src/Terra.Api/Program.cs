using System.Globalization;
using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http.Json;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Terra.Api;
using Terra.Core;
using Terra.Core.Domain;
using Terra.Core.Ingestion;
using Terra.Core.Persistence;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddTerraCore(builder.Configuration);
builder.Services.Configure<JsonOptions>(o => TerraJson.Configure(o.SerializerOptions));
builder.Services.AddSignalR().AddJsonProtocol(o => TerraJson.Configure(o.PayloadSerializerOptions));
builder.Services.AddSingleton<IEventNotifier, SignalRNotifier>();
builder.Services.AddOutputCache(o =>
{
    o.AddPolicy("events", p => p.Expire(TimeSpan.FromSeconds(15)).SetVaryByQuery("*").Tag("events"));
    o.AddPolicy("layers", p => p.Expire(TimeSpan.FromSeconds(30)).Tag("events"));
});
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        await ctx.HttpContext.Response.WriteAsJsonAsync(new { error = "rate limited", message = "Too many requests; retry in a minute." }, ct);
    };
    var perMinute = builder.Configuration.GetValue("RateLimit:PerMinute", 300);
    o.AddPolicy("api", ctx => RateLimitPartition.GetFixedWindowLimiter(ClientKey(ctx), _ => new FixedWindowRateLimiterOptions { PermitLimit = perMinute, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("heavy", ctx => RateLimitPartition.GetFixedWindowLimiter(ClientKey(ctx), _ => new FixedWindowRateLimiterOptions { PermitLimit = Math.Max(1, perMinute / 5), Window = TimeSpan.FromMinutes(1) }));
});
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["https://terra.edrian.dev"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins(origins).WithMethods("GET").AllowAnyHeader().AllowCredentials()));
builder.Services.AddHealthChecks().AddCheck<DatabaseHealthCheck>("database", tags: ["ready"]);

var app = builder.Build();

if (app.Configuration.GetValue("Database:MigrateOnStartup", true)) await TerraCore.MigrateAsync(app.Services);

app.UseExceptionHandler(e => e.Run(async ctx =>
{
    ctx.Response.StatusCode = StatusCodes.Status500InternalServerError;
    await ctx.Response.WriteAsJsonAsync(new { error = "internal error" });
}));
app.UseCors();
app.UseRateLimiter();
app.UseOutputCache();

app.MapHealthChecks("/health/live", new() { Predicate = _ => false });
app.MapHealthChecks("/health/ready", new() { Predicate = c => c.Tags.Contains("ready") });

var api = app.MapGroup("/api").RequireRateLimiting("api");

// GET /api/events — bbox, from, to, category, minMagnitude, cursor, limit (Build Guide §08; same contract as the Next.js route).
api.MapGet("/events", async (HttpRequest req, EventQueries queries, ProviderStatusService status, TimeProvider clock, CancellationToken ct) =>
{
    var q = req.Query;
    var (query, problems) = EventsQuery.Parse(q["bbox"], q["from"], q["to"], q["category"], q["minMagnitude"], q["cursor"], q["limit"], clock.GetUtcNow());
    if (query is null) return Results.Json(new { error = "invalid query", issues = problems.Select(p => new { path = p.Split(':')[0], message = p }) }, statusCode: 400);

    var page = await queries.ListAsync(query, ct);
    var wanted = Providers(query.Categories);
    var providers = await status.GetAsync(wanted, page.CountsByProvider, ct);
    var warnings = new List<Warning>();
    var now = clock.GetUtcNow();
    if (wanted.Contains("usgs") && query.From < now - TimeSpan.FromDays(7))
        warnings.Add(new("usgs", "feed-min-magnitude", "Earthquakes older than 7 days come from the USGS M2.5+ 30-day feed; smaller ones before that are not stored."));
    foreach (var p in providers)
    {
        if (!p.Ok) warnings.Add(new(p.Provider, p.FetchedAt is null ? "unavailable" : "stale", p.Error ?? "unavailable"));
        else if (p.Stale) warnings.Add(new(p.Provider, "stale", $"Last successful update {TerraJson.Iso(p.FetchedAt!.Value)}."));
    }
    if (wanted.Contains("eonet") && await status.LastRejectedAsync("eonet", ct) is > 0 and var bad)
        warnings.Add(new("eonet", "invalid-coordinates", $"{bad} EONET record(s) with out-of-range coordinates were not stored."));
    var withSource = providers.Where(p => p.SourceUpdatedAt is not null).Select(p => p.SourceUpdatedAt!.Value).ToList();
    var body = new Envelope<IReadOnlyList<CanonicalEvent>>(page.Events, now, withSource.Count > 0 ? withSource.Min() : null, providers.Any(p => p.Stale), page.NextCursor, warnings)
    {
        Providers = providers,
    };
    return Results.Json(body);
}).CacheOutput("events");

// GET /api/events/{id} — details, observations and source links.
api.MapGet("/events/{id}", async (string id, EventQueries queries, TimeProvider clock, CancellationToken ct) =>
{
    if (id.Length > 96 || id.IndexOf(':') < 1) return Results.Json(new { error = "invalid id" }, statusCode: 400);
    var ev = await queries.GetAsync(id, ct);
    if (ev is null) return Results.Json(new { error = "not found" }, statusCode: 404);
    return Results.Json(new Envelope<CanonicalEvent>(ev, clock.GetUtcNow(), ev.UpdatedAt ?? ev.ObservedAt, false, null, []));
}).CacheOutput("events");

// GET /api/layers — availability, units, attribution and freshness.
api.MapGet("/layers", async (IDbContextFactory<TerraDb> dbf, ProviderStatusService status, TimeProvider clock, CancellationToken ct) =>
{
    await using var db = await dbf.CreateDbContextAsync(ct);
    var layers = await db.LayerCatalog.AsNoTracking().OrderBy(l => l.Id).ToListAsync(ct);
    var counts = await db.Events.AsNoTracking().GroupBy(e => e.Provider).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N, ct);
    var providers = (await status.GetAsync(["usgs", "eonet"], counts, ct)).ToDictionary(p => p.Provider);
    var data = layers.Select(l => new
    {
        l.Id, l.Name, l.Provider, l.Units, l.Attribution, l.License, l.RefreshPolicy, l.Coverage, l.SourceUrl, l.Storage,
        available = l.Storage == "streamed" || (providers.TryGetValue(l.Provider, out var p) && p.FetchedAt is not null),
        freshness = providers.TryGetValue(l.Provider, out var s) ? s : null,
    });
    return Results.Json(new Envelope<object>(data, clock.GetUtcNow(), null, providers.Values.Any(p => p.Stale), null, []));
}).CacheOutput("layers");

// GET /api/analytics — region (bbox), date range, metric; aggregate counts per day or hour.
api.MapGet("/analytics", async (HttpRequest req, EventQueries queries, TimeProvider clock, CancellationToken ct) =>
{
    var q = req.Query;
    var metric = (string?)q["metric"] ?? "counts";
    var bucket = (string?)q["bucket"] ?? "day";
    var tz = (string?)q["tz"] ?? "UTC";
    var (query, problems) = EventsQuery.Parse(q["bbox"], q["from"], q["to"], q["category"], q["minMagnitude"], null, null, clock.GetUtcNow());
    if (metric != "counts") problems.Add("metric: only 'counts' is supported");
    if (bucket is not ("day" or "hour")) problems.Add("bucket: expected day or hour");
    if (!TimeZoneInfo.TryFindSystemTimeZoneById(tz, out _)) problems.Add("tz: unknown IANA time zone");
    if (bucket == "hour" && query is not null && query.To - query.From > TimeSpan.FromDays(31)) problems.Add("bucket: hourly buckets need a window of 31 days or less");
    if (query is null || problems.Count > 0) return Results.Json(new { error = "invalid query", issues = problems.Select(p => new { path = p.Split(':')[0], message = p }) }, statusCode: 400);
    var rows = await queries.CountsAsync(query, bucket, tz, ct);
    return Results.Json(new Envelope<object>(new { metric, bucket, timeZone = tz, from = TerraJson.Iso(query.From), to = TerraJson.Iso(query.To), rows }, clock.GetUtcNow(), null, false, null,
        [new Warning("terra", "counts-not-risk", "Counts of catalogued events depend on sensor coverage and feed thresholds; they are not a measure of hazard.")]));
}).RequireRateLimiting("heavy").CacheOutput("events");

app.MapHub<EventsHub>("/hubs/events");

app.Run();

static string ClientKey(HttpContext ctx) => ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";

static string[] Providers(IReadOnlyList<string>? categories) =>
    categories is null or { Count: 0 } ? ["usgs", "eonet"]
    : [.. new[] { categories.Contains("earthquakes") ? "usgs" : null, categories.Any(c => c != "earthquakes") ? "eonet" : null }.OfType<string>()];

public partial class Program;
