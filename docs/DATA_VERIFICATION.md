# DATA_VERIFICATION.md

How each data path is checked against its source. Fixtures in `data/fixtures/<provider>/<UTC date>_*` are the ground truth for unit and contract tests.

## Phase 0 — provider access (2026-12-11)
Command: `NODE_USE_ENV_PROXY=1 node scripts/acquire/smoke.mjs` (Node v22.23.5)
Result: **27 passed, 0 failed, 3 skipped** (skipped = credential not present: FIRMS, CDS retrieve, Cesium ion).
The first run had 6 failures: Open-Meteo forecast + AQ, CelesTrak ×3 (connect timeout) and PHIVOLCS (TLS chain). All passed on rerun with retry/back-off. Retries are now built in. The report records the attempt count.

| Fixture | Size / count | Used by |
|---|---|---|
| usgs/2026-12-11_all_day.geojson | 252 features | contract + normalizer tests, offline dev |
| usgs/2026-12-11_2.5_week.geojson | 485 features | timeline window tests |
| eonet/2026-12-11_events_open.geojson | 7,989 features / 7,271 ids | grouping, geometry-history, LineString handling |
| eonet/2026-12-11_events_open_50.json | 50 events | events (non-GeoJSON) schema reference |
| eonet/2026-12-11_categories.json, _sources.json | 13 categories / 33 sources | category filter labels |
| nhc/2026-12-11_CurrentStorms.json | 0 storms | Phase 4 empty-state test |
| ibtracs/2026-12-11_ACTIVE_head.csv | 40 rows + header/units | Phase 4 parser |
| nomads/2026-12-11_gfs_00z_f000_10m_uv_1p00.grib2 | 156 KB | Phase 3 decoder comparison |
| open-meteo/2026-12-11_*.json | forecast, marine, AQ (Manila / PH waters) | Phase 3 inspector |
| celestrak/2026-12-11_{stations,weather,resource}_gp.json | OMM JSON | Phase 4 SGP4 reference |
| gibs/2026-12-11_capabilities_3857_subset.json | 14 layers | imagery catalog |

## Phase 2 — events
- **USGS mapping**: `geometry.coordinates[0]` → lon, `[1]` → lat, `[2]` → `depthKm`. `properties.time` → `observedAt`, `properties.updated` → `updatedAt`. `mag` + `magType` → `magnitude` + `unit` (the magType, e.g. `ml`, `mb`, `mww`). `url` → `sourceUrl`. `status` (automatic/reviewed) → `quality`.
- **EONET mapping**: features are grouped by `properties.id`. Observations are sorted by date, and the latest one becomes the event geometry/`observedAt`. The full history is kept in `observations[]`. `magnitudeValue` + `magnitudeUnit` → `magnitude` + `unit` (no conversion). `sources[].url` → source links. LineString icebergs use the last `geometryDates` entry.
- **Revision handling**: the client store keys on canonical `id` (`provider:providerId`), so a re-fetched USGS event with a newer `updated` replaces the old record. Covered by unit test `normalize.test.ts › replaces revised events`.
- **Live vs fixture agreement**: `tests/contract` validates both fixture and live payloads with the same Zod schemas. Results go in TEST_REPORT.md.

## Rules
- A value that is null upstream stays null. Nothing is defaulted to 0.
- Units are never converted silently. Any conversion is labelled in the UI.
- Accumulated precipitation is never interpolated as an instantaneous rate (Phase 3).
