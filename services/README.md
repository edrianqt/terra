# TERRA backend (Phase 7)

ASP.NET Core 10 API plus scheduled ingestion into PostgreSQL/PostGIS (Build Guide §07, §08, §12 Phase 7).
It serves the same `/api/events` contract as the Next.js MVP routes (`packages/contracts`). The live site still uses those routes; switching it to this service is a Phase 9 hosting step.

```
Provider APIs ──► IngestionScheduler (BackgroundService, one loop per feed)
                    └─ IngestionService: HTTP (timeouts, 3 retries with jitter, Retry-After)
                         → validate + normalise (UsgsAdapter / EonetAdapter, same rules as the TS normalisers)
                         → EventStore: one transaction, advisory lock, COPY → INSERT … ON CONFLICT (idempotent)
                         → ingestion_runs row → IEventNotifier (SignalR "eventsChanged" + output-cache eviction)
PostGIS ◄──────────┘          RetentionScheduler: deletes old events/observations/run history in batches
   ▲
ASP.NET Core minimal API: /api/events, /api/events/{id}, /api/layers, /api/analytics, /health/*, /hubs/events
```

## Run locally

```bash
cd services
docker compose up -d db                                   # PostGIS 16 + 3.5 on :5432 (terra/terra, local only)
dotnet run --project src/Terra.Api --urls http://127.0.0.1:5080
curl 'http://127.0.0.1:5080/api/events?bbox=115,5,135,25&from=2026-12-06T00:00:00Z&to=2026-12-13T00:00:00Z'
# or everything in containers:  docker compose --profile full up --build
```

Migrations apply on startup (`Database:MigrateOnStartup`). To change the schema:
`dotnet ef migrations add <Name> -p src/Terra.Core -s src/Terra.Core -o Persistence/Migrations`.

## Feeds

| Feed | Interval | Notes |
|---|---|---|
| `usgs:all_day` | 60 s | all magnitudes, last 24 h; primary feed for USGS freshness (stale after 5 min) |
| `usgs:all_week` | 1 h | all magnitudes, 7 days |
| `usgs:2.5_month` | 6 h | M2.5+, 30 days |
| `eonet:open` | 15 min | primary feed for EONET freshness (stale after 45 min) |
| `eonet:closed` | 1 h | events closed in the last 30 days → `validTo`, `quality = "closed"` |

Imagery, GFS fields, satellites and climate products are **streamed** (`layer_catalog.storage`), never stored (Build Guide §07).

## Rules the store enforces

- `events.id = provider || ':' || provider_id`, unique `(provider, provider_id)`. GiST indexes on `geometry` and `anchor`; B-tree on `observed_at`.
- A replay of identical data writes nothing except `last_seen_at`/`fetched_at`. The content hash excludes `fetchedAt`.
- Updates never go backwards. USGS: a lower `updated` is ignored. EONET: an older latest-observation is ignored, and a closed event is not reopened by a snapshot of the same age.
- Observations are deduplicated by a hash of time, geometry, magnitude, unit and attributes. USGS keeps one revision row per published update. Details expose these as `rawMetadata.revisions`; the contract's `observations` stay provider observations.
- Impossible coordinates are rejected and counted (`ingestion_runs.rejected`), never corrected (D-012). A payload with the wrong shape fails the run and writes nothing.
- Retention (every 6 h): earthquakes 90 days after origin; EONET 365 days after `validTo` or last seen; run history 30 days.

## Query bounds

`from`/`to` are UTC ISO 8601 ending in `Z`. The default window is the last 24 h and the maximum is 366 days. `bbox` is west,south,east,north (west > east crosses the antimeridian). `limit` is 1–10,000 (default 5,000). `cursor` is an opaque keyset cursor (≤ 64 chars). Rate limits are per IP: 300 req/min, and `/api/analytics` gets a fifth of that. CORS allows GET only, from `Cors:Origins`.

## Tests

`dotnet test Terra.slnx`: 53 tests, run against a real PostGIS container (Testcontainers):

- Adapters reproduce the TypeScript golden files (`data/fixtures/golden`) field for field.
- Ingestion: replay is idempotent, revisions update once with no regression, EONET closures, retries and backoff, recorded failures that keep the last good data, transaction rollback, concurrent runs, retention.
- SQL listing equals an in-memory oracle of the Next.js rules (bbox, antimeridian, PAR, interval semantics, minMagnitude), cursor paging is complete, and bad queries are rejected.
- API: envelope, details, 400s, layers, analytics totals, SignalR push and cache eviction, CORS, rate limit.

`tests/unit/dotnet-contract.test.ts` then validates the recorded API responses with the shared Zod schemas, and checks they equal the TypeScript normaliser output.
