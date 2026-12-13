# PROGRESS.md

| Phase | Status | Gate date |
|---|---|---|
| 0 Foundation | ✅ Gate passed (blockers documented) | 2026-12-11 |
| 1 Dashboard & globe | ✅ Gate passed | 2026-12-11 |
| 2 Real events (USGS + EONET) | ✅ Gate passed. **MVP scope complete** | 2026-12-11 |
| 3 Fires & atmosphere | ✅ Gate passed: GFS wind particles + 2 m temperature, IMERG precipitation, Open-Meteo point card. FIRMS wired but blocked on key (K-012) | 2026-12-11 |
| 4 Cyclones & satellites | ✅ Gate passed: ~260 satellites (SGP4, verified vs Vallado), `/satellites` tracker, IBTrACS active tracks + NHC status. NHC cones pending real product (K-016) | 2026-12-12 |
| 5 Earth observation | ✅ Gate passed: `/observe` before/after swipe, 7 NASA GIBS layers with live date availability, 4 verified comparisons, UTC date timeline | 2026-12-12 |
| 6 Climate & Philippines | ✅ Gate passed: `/philippines` (PAR, PhST, live hazards, agency links), `/monitor?region=ph`, `/analytics` (counts + ERA5 anomalies via Open-Meteo, D-036). Global climate series not computed (K-023) | 2026-12-12 |
| 7 Persistence (.NET/PostGIS) | ✅ Gate passed (local + CI): ASP.NET Core 10 + PostGIS ingestion and API in `services/`, same contract as the live routes. Not deployed; the live site still uses the Next.js routes (K-027) | 2026-12-13 |
| 8 QA | ✅ Gate passed (automated): security (per-page CSP), reliability, WCAG 2.2 AA, geospatial, lab performance, visual matrix. Real-device FPS / in-app browsers pending the owner (K-031) | 2026-12-13 |
| 9 Release (terra.edrian.dev) | 🟡 MVP preview live (D-015): https://terra.edrian.dev · auto-deploys from `main` via Cloudflare Workers Builds. Phase 9 hardening still open | 2026-12-11 |

## Gate 0–2 report · 2026-12-11

**What works now**
- Cesium globe (ellipsoid, NASA GIBS imagery with three bases, coastlines, graticule, blue rim), request-render mode, picking, fly-to, home/zoom controls, disposal on unmount, WebGL-loss and no-WebGL fallbacks.
- Layout from the guide's visual references: `TERRA. / GLOBAL MONITOR` header with live status, DATA LAYERS rail, INSPECTOR cards (Selected layer · Observation time · Source / quality · Event details), event list, UTC TIMELINE with play, histogram and 24H/7D/30D windows. Mobile has a full-screen globe, layer drawer, bottom sheet and compact timeline.
- Live data: USGS earthquakes (size = magnitude, colour = depth, with legend) and NASA EONET wildfires, cyclones, volcanoes and sea/lake ice (distinct shapes). Every point has a source link and UTC timestamps.
- `/api/events`, `/api/events/{id}` with the §08 envelope, Zod validation, retries with jitter, timeouts, last-good cache, stale flag and bounded queries.
- Shareable URL state. `/about` covers methodology, licences, freshness and limitations. Later-phase routes say plainly what isn't built yet.

**Changed files** (Phase 0–2): see `git log` (initial commit).

**Commands run**: `npm run smoke`, `npm test` (39/39), `npx tsc --noEmit`, `npx eslint .`, `npm run build`, `npx opennextjs-cloudflare build`, `npx playwright test` against Node and against workerd (34/34 each), `node scripts/validate/bundle.mjs`.

**Blockers**
- K-001: GitHub repo `edrianqt/terra` must be created by the owner, or the owner must explicitly ask the agent to create it.
- K-002: FIRMS MAP_KEY (Phase 3 fires).
- K-003: Copernicus CDS account (Phase 6 climate).

**Next steps**
1. Owner: create the repo. Agent pushes and connects Cloudflare Workers Builds (terra.edrian.dev) when the release is approved.
2. Phase 4 (satellites + cyclone tracks) and Phase 5 (imagery comparison) need no credentials and can proceed.
3. Phase 3 wind field: choose a GRIB2 decode path (K-007).

## MVP release · 2026-12-11
- Worker `terra` (Cloudflare Workers Builds, repo edrianqt/terra `main`); custom domain terra.edrian.dev; also terra.edriansangco23.workers.dev.
- Verified: HTTPS 200 on /, /about, /satellites, /api/events (earthquakes, volcanoes), Cesium assets; security headers present; **e2e 34/34 passed against https://terra.edrian.dev** (1440/768/390); manual check in a real-GPU browser shows imagery, all event layers and the invalid-coordinate notice.

## Gate 3 report · 2026-12-11
**Works now:** Weather layer with live NOAA GFS 10 m wind particles and 2 m temperature (decoded in-Worker from GRIB2 and checked against eccodes), NASA IMERG daily precipitation with the GIBS legend, and a click-anywhere card comparing Open-Meteo current conditions and air quality with the GFS grid value. Every field shows its run/valid time or date and units. Reduced-motion and mobile fallbacks. Honest outage and missing-key states.
**Blocked:** FIRMS hotspots need a MAP_KEY (K-012).
**Next:** Phase 4 (cyclone tracks + satellites).

## Gate 4 report · 2026-12-12
**Works now:** `/satellites` orbital tracker (space stations, weather and Earth-resource satellites, updated every second, with orbit, epoch and age), satellite search list. Cyclones layer adds IBTrACS active best tracks (dateline-safe), latest-fix card with wind source, and NHC status.
**Not done:** NHC forecast cones (off-season, K-016).
**Next:** Phase 5 (before/after imagery comparison).

## Gate 5 report · 2026-12-12
**Works now:** `/observe` Observation lab. It offers 7 NASA GIBS layers (true colour, false colour, NDVI, precipitation, night lights), a before/after date for each side, and a draggable or keyboard divider over one shared camera. Live date availability includes gaps, with honest "no imagery" states. Four comparisons were verified against the actual tiles (Kangaroo Island fire scar, Indus floods, Typhoon Odette, night lights). It also has a UTC date timeline with play, a Worldview deep link and a shareable URL.
**Next:** Phase 6 (climate anomalies: needs a Copernicus account; Philippines preset: no dependency).

## Landing page · 2026-12-12
**Works now:** `/` is a live operations-room landing page (owner's reference style): hologram globe with live wind, quakes, storms and optional temperature or precipitation, storm, quake and peak-wind callouts, ceiling status display and four data consoles. Click the globe to dive into `/monitor` at that spot. The monitor moved to `/monitor`, and old links redirect.

## QA round 1 · 2026-12-12
An independent QA agent audited the live site and reported 15 confirmed issues. All are fixed or explained (details in `docs/TEST_REPORT.md`).
- **Wildfires freeze (critical):** each of the 7,201 fire icons was uploaded as a separate texture, freezing the page for 7–54 s every minute. Icons now share one texture. Production: at most 1.5 s, at load only, nothing recurring.
- **Intermittent 500/503 on pages:** pages are now served as static files instead of rendering on the Worker. Production: 60/60 page requests returned 200.
- **Layout and mobile:** fixed the header position on content pages, added a mobile menu, removed sideways scrolling, spaced the timeline labels, moved map credits, fixed observe labels and overlapping callouts, and stopped the event list jumping during playback.
- **Accessibility:** the layer drawer is a proper dialog (focus, Escape). Added sheet handle labels and drag, skip links, link underlines and focus outlines.
- **Resilience:** last-good copies of USGS, EONET, IBTrACS and CelesTrak data are shared across Worker instances, so rate limits (EONET 429) no longer blank the map.
- Gate: 91 unit and 98 e2e tests pass on the Worker build. QA and landing specs pass against https://terra.edrian.dev. CI is green (`ed7570b`).
- Open: wildfire first load still takes 1–2 s (K-021, Phase 8). The observe idle-redraw report was not reproduced (K-022).

## Gate 6 report · 2026-12-12
**Works now:**
- `/philippines` shows the PAGASA Philippine Area of Responsibility with a live PhST clock and live PAR tiles: earthquakes, the strongest event, tropical cyclones inside the PAR, and volcano/storm/fire events. It also has an earthquake table with CSV, ERA5 climate anomalies with a city table, and PHIVOLCS/PAGASA/HazardHunterPH links with a not-affiliated note.
- `/monitor?region=ph` filters every view to the PAR, outlines it on the globe and shows PhST times.
- `/analytics` has Global/PAR counts with caveats, tables and CSV. It also charts the Philippine-region ERA5 trend (+0.23 °C/decade, 1991–2025), annual and monthly temperature anomalies, and annual rainfall % of normal.
- Climate numbers were recomputed independently in TypeScript and spot-checked against fresh API fetches.

**Decisions:**
- D-036: ERA5 via Open-Meteo, the owner's choice.
- D-037: PAR polygon preset.
- D-038: in-house SVG charts.

**Open:**
- K-023: no global climate series.
- K-024: refresh the climate data monthly.
- K-025: USGS lists few small Philippine quakes.
- K-026: CSV download not checked on a real phone.

**Next:** Phase 7 (persistence: needs a hosting decision) or Phase 8 hardening.

## Gate 7 report · 2026-12-13
**Works now (local and CI):**
- `services/` is an ASP.NET Core 10 API with PostGIS.
- Scheduled ingestion of USGS (3 feeds) and EONET (open and closed), with retries and recorded runs.
- Idempotent transactional upserts, USGS revision history, EONET observation history and retention.
- `/api/events` (same contract), `/api/events/{id}`, `/api/layers`, `/api/analytics`, health checks, and SignalR change notices that also clear the API cache.
- A live run ingested about 11,900 real events. 53 xUnit tests run against a real PostGIS. The .NET output is checked against the shared Zod contract and the TypeScript normalisers field for field.

**Decisions:**
- D-039: stack.
- D-040: only events are persisted.
- D-041: cross-language parity tests.
- D-042: USGS revisions.
- D-043: frontend switch-over in Phase 9.

**Open:**
- K-027: hosting for the API and PostGIS (owner's decision).
- K-029: sandbox-only Docker TLS.
- K-030: other providers not yet persisted.

**Next:** Phase 8 (QA hardening), or Phase 9 (hosting decision → deploy the API and point the site at it).

## Gate 8 report · 2026-12-13
**Hardened:**
- **Security:** a strict per-page CSP (no `unsafe-inline`/`unsafe-eval` for scripts) plus HSTS and framing protection. Secrets and dependency scans run in CI. The fetcher is https-only.
- **Reliability:** offline notice; WebGL-loss handling (Cesium's panel no longer covers the controls).
- **WCAG 2.2 AA:** 0 axe violations on 21 page/viewport scans. Worst-case contrast ≥ 4.5:1 on 353 undecided elements. Focus is never obscured. Pan buttons and a divider slider replace drag-only actions.
- **Geospatial:** the TS normaliser now rejects impossible coordinates.
- **Performance:** CLS fixed on Analytics and Philippines; initial JS 150–193 KB.
- **Visual:** landing callouts fixed at 390 px.

**Real bugs found by the new tests:** 9 (listed in TEST_REPORT gate 8).

**Results:** 121 unit tests and 191 e2e tests on the Worker build.

**Decisions:** D-044 – D-047.

**Open:**
- K-031: real-device FPS and Messenger checks (owner).
- K-032: dev-only terser advisory.
- K-033: lab INP outlier.
- K-034: Cesium patch.

**Next:** Phase 9 release (hosting decision for the .NET API + PostGIS, then backups, alerts and the case study).
