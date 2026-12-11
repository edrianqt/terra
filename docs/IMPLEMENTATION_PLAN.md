# IMPLEMENTATION_PLAN.md

Derived from Build Guide v1.0 §09–§13. Each phase ends at a gate. Gates are evidenced in `docs/TEST_REPORT.md`.

| Phase | Scope | Gate | Estimate (guide) |
|---|---|---|---|
| 0 Foundation | Repo, AGENTS.md, tracking docs, source registry, env template, CI, provider smoke tests + dated fixtures | Reproducible install/build, provider smoke tests, unresolved dependencies documented | 0–2: 7–12 days |
| 1 Dashboard & globe | One Cesium Viewer (ellipsoid, GIBS imagery, attribution, home camera, `requestRenderMode`). Layer rail, inspector, UTC timeline, accessible list, mobile bottom sheet. Dispose on unmount | Desktop/mobile screenshots, no hydration errors, camera navigation + imagery fallback tested | |
| 2 Real events | `/api/events` (USGS + EONET) with Zod validation → canonical contract. Point primitives, stable IDs, picking, fly-to; filters by magnitude, category, time. Empty/error/stale states; source links | Live = fixture schema, revisions replace, empty/error/stale work, source links visible | |
| 3 Fires & atmosphere | FIRMS (key), Open-Meteo point inspector, GFS u/v → tiled grid → particle advection, temp/precip rasters with legends | Fixture comparison vs source grid, units/timestamps, mobile fallback | 3–4: 10–14 days |
| 4 Cyclones & satellites | IBTrACS tracks, NHC products where issued, antimeridian splitting. CelesTrak GP + satellite.js SGP4 → ECEF, orbit + position | Sample positions vs reference propagation; epoch + stale shown; dateline test | |
| 5 Earth observation | GIBS capabilities → date-enabled layers. Before/after split with synced camera; UTC timeline, cancel superseded requests | Date changes load correct imagery; missing dates show unavailable; attribution | 5–6: 10–14 days |
| 6 Climate & Philippines | Copernicus anomalies (area-weighted), ECharts with tables + CSV. PH preset, Asia/Manila display, PHIVOLCS/PAGASA/HazardHunterPH links | Independent recompute of sample stats, region filters, missing data | |
| 7 Persistence | ASP.NET Core adapters, BackgroundService, PostGIS upserts, retention, SignalR invalidations | Replay, retries, idempotency tests | 7–9: 9–14 days |
| 8 QA | Performance, reliability, a11y (WCAG 2.2 AA), security, geospatial, visual matrix | Targets in guide §12 | |
| 9 Release | Hosting, HTTPS, CORS, health, logs, backups, alerts; terra.edrian.dev; methodology + case study | Reproducible deploy + rollback | |

## Current routing plan
- `/` Global monitor: rail · globe · inspector · timeline (Phases 1–2, extended by 3–4)
- `/observe` Imagery comparison (Phase 5)
- `/analytics` Regional counts/trends (event counts in Phase 2+, climate in Phase 6)
- `/satellites` Orbit tracker (Phase 4)
- `/philippines` Regional preset + official links (Phase 6)
- `/about` Methodology, licences, freshness, limitations (Phase 1, updated every phase)

Routes for later phases ship early as honest "not yet available" pages that link back to `/`. They never show placeholder data.

## Visual references
`docs/reference/ui-*.png` (four guide mockups). These are implemented as layout and style, not as data: header `TERRA. / <VIEW>`, live/freshness tag (the mockups say "CONCEPT • NOT LIVE"; production shows real feed state), DATA LAYERS rail with radio dots, INSPECTOR cards (Selected layer · Observation time · Source / quality · Event details), bottom UTC TIMELINE with play control.
