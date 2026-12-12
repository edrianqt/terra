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

## Phase 6 · ERA5 climate anomalies (2026-12-12)

**Data.** Daily ERA5 (`models=era5`, 0.25°, GMT days) for 1991-01-01 → 2026-11-30 from the Open-Meteo archive. Two point sets (`scripts/climate/point_sets.json`):
- `ph-grid`: 35 points, 5–20°N × 117.5–127.5°E at 2.5°.
- `ph-cities`: the cells nearest Manila, Baguio, Tuguegarao, Legazpi, Iloilo, Cebu, Puerto Princesa and Davao.

43/43 points were fetched with no incomplete month (every regional month has 100 % weight). Committed per-point monthly series: `data/climate/points/` (700 KB). Raw daily files were not committed.

**Method** (`scripts/climate/compute_anomalies.py`):
- Monthly mean of daily means (°C), and monthly sum (mm).
- Per-cell 1991–2020 climatology, requiring ≥ 25 of 30 years.
- Anomaly = value − climatology.
- Regional value = cos(lat)-weighted mean, requiring ≥ 90 % of the weight; otherwise null, never infilled.
- Annual value = mean of 12 monthly anomalies, complete years only; 2026 is reported as year-to-date (11 months).
- Trend = OLS of annual anomalies 1991–2025, with 1 s.e.

**Checks.**
| Check | Result |
|---|---|
| Independent recompute (TypeScript `lib/climateStats.ts` vs Python product), all 431 regional monthly T anomalies | max diff < 0.0006 °C (rounding) |
| Annual means (35 years) and trend | match within 0.0006; trend +0.233 °C/decade (s.e. 0.026) |
| Precipitation anomalies (every 7th month) | match within 0.006 mm |
| Baseline anomalies average to 0 for each calendar month 1991–2020 | |mean| < 0.001 °C for all 12 months |
| City latest-month anomalies vs own-cell climatology | match |
| Missing-data rule: 5 of 35 cells (≈ 14 % weight) removed → month null; 1 cell removed → month kept | as specified |
| Fresh one-month refetch vs stored monthly values (`scripts/validate/era5_spotcheck.py`): 5 samples | max ΔT 0.0003 °C, ΔP 0.000 mm |
| Plausibility | Manila Apr 2024: 30.9 °C mean, 3 mm (record El Niño heat/drought). Davao Feb 1998: 33.7 mm (1997–98 El Niño). 12.5°N 125°E Nov 2013: 236.8 mm (Haiyan). Warmest years: 2024 (+0.77), 2023, 2020, 2016, 2025. |

**Not done.** There is no comparison against PAGASA station records (none are machine-readable to TERRA), and no global series (K-023).

## Phase 6 · Philippine region filter
- PAR vertices checked against PAGASA's page (unit test pins them).
- Point-in-polygon unit tests: inside, outside, on-edge, and the 15°N 115°E – 21°N 120°E diagonal from both sides; Taiwan above 25°N and Singapore are outside.
- e2e: the regional monitor's event count equals an independent in-test ray-cast count of the API events (±2 for quakes arriving between fetches) at all three viewports.
