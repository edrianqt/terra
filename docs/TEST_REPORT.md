# TEST_REPORT.md

All results below were executed. Nothing is assumed. Environment: Linux sandbox, Node v22.23.5, Next.js 16.5.1, CesiumJS 1.148.1, Playwright Chromium headless shell 160 with SwiftShader (software WebGL).

---

## Gate 0 — Foundation · 2026-12-11 · PASSED (with documented blockers)

| Check | Command | Result |
|---|---|---|
| Reproducible install | `npm install` (root workspaces) | ✅ 0 vulnerabilities reported |
| Build | `npm run build` | ✅ |
| Provider smoke tests | `npm run smoke` | ✅ 27 passed · 0 failed · 3 skipped (credentials: FIRMS, CDS, Cesium ion). First run: 6 connection/TLS failures, all passed on retry → retries built in |
| Fixtures saved | `data/fixtures/*/2026-12-11_*` | ✅ 18 files (USGS, EONET, NHC, IBTrACS, NOMADS GRIB2, Open-Meteo, CelesTrak, GIBS) |
| Terms / attribution / quotas | Provider pages (via web search) | ✅ recorded in SOURCE_REGISTRY.md |
| Unresolved dependencies | — | Documented: K-001 repo, K-002 FIRMS key, K-003 CDS account |

## Gate 1 — Dashboard & globe · Gate 2 — Real events · 2026-12-11 · PASSED

### Static checks
| Check | Result |
|---|---|
| `tsc --noEmit` | ✅ 0 errors |
| `eslint .` | ✅ 0 problems (4 errors found and fixed: impure `Date.now` in render, ref writes during render, setState in effect, unused import) |

### Unit + contract tests — `npm test` (Vitest 5.1.2)
**39 passed / 39** (3 files)
- Provider payloads (USGS all_day, 2.5_week; EONET open) validate against Zod schemas.
- USGS: lon/lat order, depth from `coordinates[2]`, UTC ISO from epoch ms, magType preserved, nulls stay null, **revised duplicate keeps the latest `updated`**, non-earthquake types excluded.
- EONET: one event per id (7,271), full sorted history, latest observation drives geometry/time, LineString icebergs, units verbatim (acres, NM², kts).
- **Found by tests:** two EONET records with impossible coordinates (`EONET_20386` [189, 7], `EONET_20156` [14, 200]). Now rejected and reported (D-012).
- Query validation rejects bad bbox, out-of-range lat, unknown category, limit 0 / 100000, non-ISO `from`.
- Service: feed window selection, live data = fixture count, minMagnitude + bbox, EONET interval semantics, history stripped from lists, cursor pagination without overlap, **empty feed**, **network failure → unavailable (no data)**, **malformed payload rejected**, **429 after TTL → last good served with `stale: true`**, cache hit within TTL.
- geo-utils: lon wrap, antimeridian bbox, **dateline track split with interpolated crossing latitude**, haversine.

### End-to-end — `npm run e2e` (Playwright, live upstreams)
Projects: desktop 1440×900 · tablet 768×1024 · mobile 390×844 (Pixel 7).

| Target | Passed | Failed | Skipped (by design*) |
|---|---|---|---|
| Node (`next start`) | **34** | 0 | 11 |
| Cloudflare Worker (`wrangler dev`, workerd) | **34** (14 desktop + 20 tablet/mobile) | 0 | 11 |

\*Skips: API contract tests run once (desktop). Keyboard and filter-rail tests are desktop-only. The drawer/sheet test is mobile/tablet only.

Covered: live load with **no hydration or runtime errors**; select → inspector (magnitude, depth, UTC + local time, quality, USGS link) and `sel=` in URL; EONET details from `/api/events/{id}` with observation count; layer toggles and magnitude filter; honest unavailable layer (Weather → Phase 3); window switch refetches the correct range; playback runs and returns to LIVE; shared URL restores view; **503 outage → "Feeds unavailable", empty list, no fake data**; **stale payload → "Degraded" + reason**; **no WebGL → fallback message, list still works**; keyboard focus visible and Enter toggles; mobile drawer and bottom sheet, with the whole sheet reachable by scrolling; secondary routes 200; API envelope (§08 fields), `Cache-Control s-maxage=60`, 400 on bad queries, 404/400 on details.

Defects found and fixed during the gate:
1. `Intl.DateTimeFormat` RangeError (dateStyle + timeZoneName) crashed the page on selection. Fixed; panels now have their own error boundaries.
2. Mobile half-sheet was translated half off-screen, making the lower list unreachable. Sheet now changes height.
3. Prerendered pages hung on workerd with Cache Components on (D-010).
4. Test harness: `<-loopback>` in the Chromium proxy bypass sent localhost traffic to the sandbox proxy (405s). Test-only; fixed.

### Performance (measured)
| Metric | Target (guide §12) | Measured |
|---|---|---|
| Initial non-map shell JS (gzip) | < 250 KB | **235.6 KB** (15 files) — `node scripts/validate/bundle.mjs` |
| Cesium (lazy, after shell) | lazy-loaded | 1,276.7 KB gzip, 2 files, loaded via `next/dynamic` + dynamic `import('cesium')` |
| `/api/events` 7-day earthquakes | — | 2.4 MB raw JSON, 1.5 s cold (USGS fetch + parse), cached 60 s |
| FPS 30 mobile / 50 desktop | named devices | **Not measured.** SwiftShader is not representative. Phase 8 on real devices. |

### Screenshots
`docs/screenshots/phase-1-2/`: desktop-1440 (monitor, selected), tablet-768 (monitor, selected, drawer, sheet), mobile-390 (monitor, selected, drawer, sheet).

## MVP release check · 2026-12-11
| Target | Passed | Failed | Skipped (by design) |
|---|---|---|---|
| Production `https://terra.edrian.dev` (Cloudflare Worker) | **34** | 0 | 11 |
Command: `E2E_BASE_URL=https://terra.edrian.dev npx playwright test`. GitHub Actions CI on `main`: all steps green.

---

## Gate 3 — Fires & atmosphere · 2026-12-11 · PASSED (fires blocked on credential, K-012)

| Check | Result |
|---|---|
| `npm run typecheck` | ✅ |
| `eslint .` | ✅ 0 problems |
| `npm test` (Vitest) | ✅ **57 / 57** (5 files) |
| OpenNext Worker build + `wrangler dev` | ✅ `/api/fields/gfs` 200 (391,644 B), `/api/point` 200 |
| E2E on Worker, 1440 / 768 / 390 | ✅ **49 passed**, 0 failed, 17 skipped by design. One Phase 2 assertion updated: Weather is now available, so the "unavailable layer" check uses Satellites (Phase 4) |

**Fixture comparison vs source grid (guide gate):** the TypeScript GRIB2 decoder was compared to ECMWF eccodes 2.x on `gfs_00z_f000_10m_uv` and `gfs_00z_f006_uv10m_t2m`. Metadata (parameter, level, run, forecast hour, grid) matches. All sampled values (every 997th + last) match to 1e‑6, and min/max/mean match to 1e‑6. After int16 packing, every sample is within 0.005 (m/s, °C) of eccodes, with K→°C applied. Reference generator: `scripts/validate/grib_reference.py`.

**Units and timestamps:** the field header carries run, forecast hour and valid time (UTC), and units per variable (`m/s`, `°C` with conversion note). The rail shows "GFS run … +N h · valid … Model forecast, not observations." Open-Meteo units are passed through verbatim. Precipitation is labelled as a 15‑min total. IMERG shows its date (latest in the GIBS domain, which has gaps).

**Mobile fallback:** 1,400 particles on small or coarse-pointer screens (4,000 on desktop). Reduced motion gives static ticks that never animate (tested). Particle rendering is a 2D overlay and doesn't block globe input.

**Failure states (tested):** GFS 503 → "GFS unavailable … No field is drawn", with 0 wind pixels. FIRMS without a key → explicit message, nothing drawn. `/api/point` and `/api/imagery/latest` reject bad input (400, allowlisted layers only).

**Performance:** GFS decode + encode 9.4 ms/run in Node (K-013). Shell JS unchanged by Phase 3 code paths (weather modules load with the globe chunk).

**Not done:** FIRMS live fixture comparison (no key, K-012).

Screenshots: `docs/screenshots/phase-3/` (wind, temperature + precipitation at 1440/768/390).

---

## Gate 4 — Cyclones & satellites · 2026-12-12 · PASSED (NHC cones not verifiable off-season, K-016)

| Check | Result |
|---|---|
| typecheck / eslint | ✅ / ✅ 0 problems |
| `npm test` | ✅ **73 / 73** (6 files) |
| OpenNext Worker build + workerd | ✅ |
| E2E on Worker (1440 / 768 / 390) | ✅ **62 passed**, 0 failed (monitor 31, weather + tracks + api 31). Three Phase 2 assertions updated because Satellites and `/satellites` now exist |

**Sample positions vs reference propagation (guide gate):** `satellite.js` SGP4 compared with Vallado's `sgp4` (Python, `omm.initialize`) for 9 satellites (ISS, POISK, CSS Tianhe, DMSP F16/F17, Meteosat‑9, SCD 1/2, Techsat 1B) at 3 times up to 1.8 days from epoch. TEME position difference < 1 m, velocity < 1 mm/s, for all. ISS geodetic sanity: altitude 380–450 km, |lat| ≤ inclination, speed 7.5–7.8 km/s, period 90–94 min.
**Epoch and stale shown:** the satellite card shows epoch (UTC) and age. Elements older than 3 days are flagged "accuracy reduced" (tested by shifting fixture epochs 5 days). CelesTrak outage gives an explicit message with no positions (tested).
**Dateline:** a South Pacific track crossing 180° splits into two polylines meeting at ±180 with interpolated latitude (unit). IBTrACS 0–360 longitudes are normalised to ±180 (unit).
**IBTrACS parser:** live fixture, 2 storms / 40 fixes, 0 rejected; units row skipped; impossible latitude rejected; wind source labelled.
**Build defect found and fixed:** Turbopack hung on `satellite.js`'s WASM glue (D-022).

Screenshots: `docs/screenshots/phase-4/` (ISS with orbit, cyclone track, at 1440/768/390).

---

## Gate 5 — Earth observation · 2026-12-12 · PASSED

| Check | Result |
|---|---|
| typecheck / eslint | ✅ / ✅ 0 problems |
| `npm test` | ✅ **86 / 86** (7 files) |
| OpenNext Worker build + workerd | ✅ |
| E2E on Worker (1440 / 768 / 390) | ✅ **73 passed**, 0 failed (monitor + observe 42, weather + tracks + api 31). One Phase 2 route assertion updated because `/observe` now exists |

**Date changes load correct imagery (gate):** a preset requests GIBS tiles for exactly `Bands721@2019-12-14` and `@2020-01-12`. Stepping the AFTER date loads the new date. A fast scrub across 3 days requests only the final day (0 intermediate tiles), and a superseded date's requests stop.
**Missing dates show unavailable (gate):** NOAA-20 2018-02-22 (gap between periods) and Black Marble 2014 (annual layer) are labelled "no imagery" with the nearest available date, and **no tiles are requested** for them. The "use nearest" button restores imagery. A GIBS availability outage states "Date availability unknown", with no guessed dates.
**Attribution (gate):** the notes panel credits NASA GIBS / EOSDIS. Each Cesium imagery credit names layer + date. Side labels show layer and UTC date. A Worldview deep link opens the same layer/date/extent.
**Other:** the divider is keyboard-operable (ArrowLeft → `split=0.480`, divider at 48%). The view is shareable via URL. Domain parsing is tested on 7 dated DescribeDomains fixtures (gaps, annual, future, malformed).

Screenshots: `docs/screenshots/phase-5/` (Kangaroo Island comparison at 1440/768/390).

---

## Landing "operations room" · 2026-12-12 · PASSED

| Check | Result |
|---|---|
| typecheck / eslint | ✅ / ✅ 0 problems |
| `npm test` | ✅ **89 / 89** (8 files), including landing statistics vs numpy recompute (global mean 2 m T 13.56 °C, peak wind 49.27 m/s @ 10°S 76°E, zonal means) |
| OpenNext Worker build + workerd | ✅ `/` 200, legacy `/?layers=…` 307 → `/monitor?layers=…` |
| E2E on Worker (1440 / 768 / 390) | ✅ **89 passed**, 0 failed (landing + monitor 47, observe + weather + tracks + api 42) |
| Initial shell JS (before load) | ✅ `/` 142.5 KB gzip · `/monitor` 182 KB gzip (target < 250 KB). Cesium 1.3 MB lazy |

Landing tests: live status lines (feeds, GFS run, 24 h quake count), four consoles, globe and anchored callouts, layer chips (aria-pressed), **globe click dives to `/monitor?cam=…,3500000`**, a callout opens the monitor with `sel=`, a CelesTrak outage is shown in the feed console and status, and old links redirect.
**Defect found and fixed:** client-side navigation during a camera flight crashed the next page (D-029).
Screenshots: `docs/screenshots/landing/` (1440, 768, 390 full page).

---

## Independent QA audit + fixes · 2026-12-12

A separate QA agent, which had not seen the implementation, audited https://terra.edrian.dev at 1440/768/390 (Playwright, SwiftShader, axe-core, CPU profiles, heap). It reported 15 confirmed issues. Status:

| ID | Issue | Fix | Verified by |
|---|---|---|---|
| C1 | Wildfires layer: 7–54 s main-thread stalls, page unresponsive | Glyphs as data URLs (shared atlas entry); skip identical rebuilds (D-033) | Long tasks over 60–75 s: max 1.0–1.9 s at load only, none recurring, heap flat 54 MB (was 141 MB) |
| M1 | 4–7% 500/503 (1102) on pages | Static HTML assets (D-032) | workerd: pages served without the Worker (`x-opennext` absent) |
| M2 | Header at bottom on /about, /analytics, /philippines | `.page .topbar { grid-area: auto }` | `qa.spec` M2: header y < 80 on all pages and sizes |
| M3 | No navigation ≤900 px | Compact menu | `qa.spec` M3 |
| M4 | Landing horizontal overflow on mobile | `overflow-x: clip` | `qa.spec` M2/M4: scrollWidth ≤ viewport on 7 pages × 3 sizes |
| m1 | EONET 429 → empty data | Persisted last-good copy (D-034) | unit: cold isolate + 429 serves copy marked stale; fresh copy skips upstream |
| m2 | Mobile timeline labels overlap | Every other tick ≤900 px | visual |
| m3 | List jumps during playback (CLS 0.59) | List holds the window during playback | `qa.spec` m3: CLS < 0.1, same top row |
| m4 | Credits hidden by sheet/timeline | Credits top-right ≤900 px | visual |
| m5 | Observe mobile labels clip dates; divider over timeline | Dates kept, layer name hidden ≤900 px; z-order | visual |
| m6 | Landing callouts overlap | Box-based overlap resolution (reads before writes) | visual |
| m7 | Drawer/sheet a11y | Dialog semantics, focus, Escape, inert, action labels, drag | `qa.spec` m7 |
| m8 | Teardown warning (shared Material) | One material per grid line | — |
| m9 | Observe idle redraws | Not reproduced after tiles settle (K-022) | renders.mjs: 0/s |
| m10 | Link contrast, date focus, 126 tabs to timeline | Underlines, focus outlines, skip links | `qa.spec` m10 |

Gate after fixes (Worker build with static pages): **91/91 unit**, **98 e2e passed / 0 failed** (landing + monitor 47, observe + weather + tracks + api 42, QA regressions 9). Initial shell `/` 142.5 KB gzip.

---

## Gate 6 · Climate and Philippines · 2026-12-12

**Scope built**
- `/philippines`:
  - PAR definition with its PAGASA source, a live PhST/UTC clock, and live tiles for the PAR (earthquakes, strongest, tropical cyclones with a recent fix inside the PAR, EONET volcano/storm/fire events) with 24H/7D/30D windows.
  - Recent-earthquake table in PhST, with UTC on hover, and a CSV download.
  - ERA5 climate summary and city table.
  - Official links (PHIVOLCS, PAGASA, HazardHunterPH) and a not-affiliated note.
- `/monitor?region=ph`: PAR polygon filter on every view, dashed PAR outline on the globe, PhST in the list and inspector, a "Show whole globe" reset, and a header that says it is the regional view.
- `/analytics`:
  - Global or PAR filter and window, both kept in the URL.
  - Earthquakes per hour or day (UTC, or PhST for the PAR), with partial bins labelled.
  - Magnitude classes and EONET counts.
  - Count caveats (no causal or hazard claims), plus tables and CSV.
  - ERA5 trend, warmest year, year-to-date and latest month.
  - Annual and 36-month temperature anomaly and annual rainfall % of normal charts (diverging), each with a table view and monthly CSV.
  - Source, licence and caveat notes.
- About: the sources table now lists all 11 upstreams.

**Commands and results**
| Command | Result |
|---|---|
| `npm ci` | ✅ exit 0 |
| `npm run typecheck` | ✅ exit 0 |
| `npm run lint -w apps/web` | ✅ 0 problems |
| `npm test` | ✅ 103/103 (9 files; `phase6.test.ts` 12 tests: PAR vertices and polygon edge cases, PhST formatting, CSV quoting and formula guard, independent ERA5 recompute, missing-data rules) |
| `npm run build:worker` (Next build + OpenNext + static HTML) | ✅; `/analytics` and `/philippines` prerendered static (○) |
| `python3 -I scripts/validate/era5_spotcheck.py` | ✅ max ΔT 0.0003 °C, ΔP 0 mm over 5 fresh refetches |
| e2e on workerd (wrangler dev), 1440/768/390, full suite in 3 chunks | ✅ 113 passed, 0 failed (55 + 27 + 31; skips are viewport-specific tests) |
| e2e after final fixes (phase6, qa, monitor, api) | ✅ 58 passed, 0 failed |

**Found and fixed during the gate**
- On phones the new pages were 652 px wide inside a 390 px viewport: grid `min-width:auto` plus the chart's 640 px starting width. Mobile Chromium zoomed out, and taps missed their targets. The fix is `min-width:0` on page/chart/table containers and a 320 px chart start width; scrollWidth is now 390. The existing QA M2/M4 overflow test also covers these pages now.
- Count chart y-axis repeated labels ("2, 2, 1, 1"): now whole-number ticks only.
- The regional e2e read the list before both feeds had loaded; it now waits for the count to settle.

**Screenshots:** `docs/screenshots/phase-6/` (Philippines 1440/390, Analytics PAR 1440/390, regional monitor 1440).

**Not verified:** real-device CSV download on phones (K-026). There is no global climate series (K-023).

---

## Gate 7 · Persistence (.NET + PostGIS) · 2026-12-13

**Scope built (`services/`)**
- ASP.NET Core 10 API, with endpoints `/api/events`, `/api/events/{id}`, `/api/layers`, `/api/analytics`, `/health/live`, `/health/ready` and SignalR at `/hubs/events`.
- Provider adapters: USGS and EONET open and closed feeds.
- Scheduled BackgroundService jobs for 5 feeds, plus retention.
- Transactional idempotent upserts (COPY plus ON CONFLICT, advisory lock).
- Migrations, with GiST and B-tree indexes.
- Output cache evicted on change, per-IP rate limits, CORS (GET only, configured origins), bounded queries.
- Dockerfile and docker-compose (local PostGIS).
- CI `backend` job.

**Commands and results**
| Command | Result |
|---|---|
| `apt-get install dotnet-sdk-10.0` / `docker pull postgis/postgis:16-3.5` | ✅ SDK 10.0.116; image pulled |
| `dotnet build services/Terra.slnx -c Release` | ✅ 0 warnings (warnings are errors) |
| `dotnet ef migrations has-pending-model-changes` | ✅ no pending changes |
| `dotnet test services/Terra.slnx -c Release` | ✅ **53/53** against PostGIS (Testcontainers), 53 s |
| `npx vitest run tests/unit/dotnet-contract.test.ts` (REQUIRE_DOTNET_ARTIFACTS=1) | ✅ 6/6. Recorded .NET responses pass the Zod contract; every USGS event, every EONET list item and an EONET detail with observations deep-equal the TS normaliser output (except `fetchedAt`) |
| `npm test` | ✅ 111/111 (11 files; adds `golden.test.ts`, `dotnet-contract.test.ts`) |
| `npm run typecheck`, `npm run lint -w apps/web` | ✅ |
| Live run: `docker compose up -d db` + `dotnet run` against real USGS/EONET (2026-12-13 03:45 UTC) | ✅ all 5 feeds succeeded first attempt: all_day +182, all_week +2,012 (~1 revision), 2.5_month +1,886, eonet:open +7,274 (2 rejected coords), eonet:closed +526. The second all_day run: 182 unchanged, 0 writes |
| Live responses (7.8 MB mixed, 5.9 MB wildfires, one detail) vs Zod `EventsResponse` / `envelope(CanonicalEvent)` | ✅ valid |
| Published API in `mcr.microsoft.com/dotnet/aspnet:10.0` (runs as uid 1654) | ✅ `/health/ready` 200 "Healthy", `/api/layers` 8 layers |
| `docker build` of the real Dockerfile in the sandbox | ❌ NU1301 UntrustedRoot: the sandbox's TLS proxy (K-029). Verified in CI instead |

**Test inventory (xUnit)**
| Area | What is proven |
|---|---|
| Adapters (9) | USGS all_day and EONET open match the TS golden files field for field. Closed feed sets validTo. Impossible coordinates rejected and reported. Wrong shape throws. Latest USGS revision wins |
| Ingestion (12) | Schema/indexes. **Replay is idempotent** (0 writes, 0 notifications). Revision updates once and an older replay never regresses. EONET closing, with no reopen by a stale snapshot. **Retries**: 503 → 429 (Retry-After) → 200 succeeds in 3 attempts. Failures (503 ×4, malformed JSON, wrong shape, timeout ×4) are recorded and keep the last good data. A database error rolls back the whole run. 4 concurrent runs → 249 rows. Retention by age, with cascades |
| Queries (19) | SQL equals an in-memory oracle of the Next.js rules for 7 query shapes (incl. PAR bbox, antimeridian, interval semantics, minMagnitude). Keyset paging returns each event once in order (cursor ≤ 64 chars). Unbounded/malformed queries are rejected. Analytics totals equal the listing. Detail observations are in time order |
| API (13) | Health. Envelope + provider freshness + warnings. Details with observations / USGS revisions, 404/400. Six 400 cases. Layers (persisted vs streamed) and analytics. **SignalR push of changed ids and cache eviction**. CORS. Rate limit 429 |

**Found and fixed during the gate:** `bbox` accepted west = 181°, in both the .NET parser and the shared Zod contract. Both now validate all four edges.

**Not done here:** deployment, and switching the live frontend to this API (K-027, Phase 9).

---

## Gate 8 · QA hardening · 2026-12-13

Targets from guide §12, Phase 8. Every run below used the Cloudflare Worker build (`npm run build:worker` + `wrangler dev`). Headless Chromium with SwiftShader (software WebGL) at 1440 / 768 / 390.

### Security
| Check | Result |
|---|---|
| Per-page CSP with hashed inline scripts; no `unsafe-inline`/`unsafe-eval` for scripts (D-044) | ✅ 7 pages; longest `_headers` line 1,121 chars (limit 2,000) |
| `security.spec`: headers + zero CSP violations while using each page, globe renders | ✅ 24/24 (8 tests × 3 viewports). **The first run caught the CSP breaking the globe** (knockout `eval`, Cesium WASM). Fixed by D-045 + `'wasm-unsafe-eval'` |
| HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP | ✅ assets and Worker (API) responses |
| `scripts/validate/secrets-scan.mjs` (client bundle + 262 tracked files) | ✅ none. Cesium's public default ion token is allowed by exact value |
| `npm audit --omit=dev` | ✅ 0 vulnerabilities (dev-only: 4 moderate in terser, K-032) |
| `dotnet list package --vulnerable --include-transitive` | ✅ none (3 projects) |
| Fetcher: https only, no URL credentials, allowlisted hosts (new) | ✅ unit |

### Reliability
| Check | Result |
|---|---|
| Unit: timeout + bounded retry, 429/5xx retried, 4xx not, allowlist/https refusal without network | ✅ `phase8.test.ts` |
| Existing: malformed payload, empty feed, 429 → last good (stale), cold isolate fallback, outage states | ✅ (earlier gates, still green) |
| e2e `reliability.spec`: offline notice + data kept + recovery; WebGL context loss → message + reload, list still works; empty feed → honest empty state; camera follows selection; dateline camera | ✅ 15/15. **Found and fixed:** Cesium's own error panel covered the controls after context loss on tablet/phone |

### Accessibility (WCAG 2.2 AA)
| Check | Result |
|---|---|
| axe-core (wcag2a/aa, 21a/aa, 22aa) on 7 pages × 3 viewports after data loads | ✅ 21/21, 0 violations (24–30 rules pass per page, including target-size) |
| Worst-case contrast for the 353 elements axe could not decide, composited over pure black and white (`contrast.mjs`) | ✅ all ≥ 4.5:1 / 3:1 after raising the landing footer from 4.18:1 |
| 2.4.11 Focus not obscured: tab through 4 pages × 3 viewports | ✅ after fixes (the observe drawer was focusable while closed; Cesium credits sat under the panel) |
| 2.5.7 Dragging: pan buttons move the globe; one click moves the observe divider | ✅ |
| Prohibited ARIA (aria-label on div/span/p) | ✅ fixed in 5 places |

### Geospatial
`phase8.test.ts` covers:
- [lon, lat] order: a swapped Manila latitude of 120.98 is **rejected**.
- ±180/±90 bounds.
- Poles: distance and bbox.
- The dateline: wrap, bbox, track split, short-way distance.
- Geometry types: only Point, LineString and Polygon.
- Track anchoring.
- UTC Z and whole seconds, with offsets rejected.
- Units preserved: km depth, magType, EONET kts.

All pass. **Found and fixed:** the TS USGS normaliser let impossible coordinates through. They are now rejected and reported with an `invalid-coordinates` warning, matching the .NET adapter.

### Performance (lab; `scripts/validate/vitals.mjs`, mobile = 4× CPU throttling)
```
┌─────────┬───────────┬────────────────┬───────┬───────┬───────┬───────┬───────┬───────────┐
│ (index) │ device    │ path           │ jsKB  │ lcpMs │ cls   │ tbtMs │ inpMs │ handlerMs │
├─────────┼───────────┼────────────────┼───────┼───────┼───────┼───────┼───────┼───────────┤
│ 0       │ 'desktop' │ '/'            │ 162.8 │ 716   │ 0.013 │ 1565  │ 0     │ 0         │
│ 1       │ 'desktop' │ '/monitor'     │ 190.5 │ 308   │ 0.007 │ 1199  │ 14320 │ 26        │
│ 2       │ 'desktop' │ '/observe'     │ 160   │ 388   │ 0.004 │ 1071  │ 0     │ 0         │
│ 3       │ 'desktop' │ '/satellites'  │ 190.5 │ 260   │ 0.039 │ 1258  │ 0     │ 0         │
│ 4       │ 'desktop' │ '/analytics'   │ 164   │ 124   │ 0.009 │ 75    │ 24    │ 6         │
│ 5       │ 'desktop' │ '/philippines' │ 162.1 │ 148   │ 0.01  │ 0     │ 16    │ 4         │
│ 6       │ 'desktop' │ '/about'       │ 150.4 │ 172   │ 0.009 │ 0     │ null  │ null      │
│ 7       │ 'mobile'  │ '/'            │ 162.8 │ 404   │ 0.049 │ 1989  │ 0     │ 0         │
│ 8       │ 'mobile'  │ '/monitor'     │ 190.5 │ 252   │ 0.001 │ 1623  │ 0     │ 0         │
│ 9       │ 'mobile'  │ '/observe'     │ 159.9 │ 248   │ 0.001 │ 3456  │ 0     │ 0         │
│ 10      │ 'mobile'  │ '/satellites'  │ 190.5 │ 224   │ 0.001 │ 1580  │ 64    │ 3         │
│ 11      │ 'mobile'  │ '/analytics'   │ 164   │ 272   │ 0.012 │ 741   │ 56    │ 32        │
│ 12      │ 'mobile'  │ '/philippines' │ 162.1 │ 312   │ 0     │ 70    │ 40    │ 19        │
│ 13      │ 'mobile'  │ '/about'       │ 150.4 │ 288   │ 0     │ 16    │ null  │ null      │
└─────────┴───────────┴────────────────┴───────┴───────┴───────┴───────┴───────┴───────────┘
over target: desktop /monitor
```
- **Initial JS:** 150–193 KB compressed on every page (target ≤ 250).
- **LCP:** ≤ 0.72 s everywhere.
- **CLS:** ≤ 0.05 everywhere. Analytics was 0.21 desktop / 0.67 mobile before space was reserved, and Philippines 0.115 before the fixed table slot.
- **INP:** handler time ≤ 32 ms everywhere. The desktop `/monitor` 14.3 s outlier did not reproduce in 3 repeats (40–48 ms) and is a SwiftShader stall (K-033).
- **TBT:** TBT on globe pages reflects software WebGL (~0.8 s per frame).
- **FPS:** real-device FPS is not measured (K-031).

### Visual matrix
`docs/screenshots/phase-8/`: 7 pages × 1440 / 768 / 390 (21 JPEGs), reviewed. **Found and fixed:** at 390 px the landing callouts overlapped the layer chips and ran off screen. They now avoid both, and a callout with no room is hidden. Measured at 390 / 768 / 1440: 0 overlaps, 0 off-screen, 0 hidden callouts focusable.

### Gate commands
| Command | Result |
|---|---|
| `npm run typecheck`, `npm run lint -w apps/web` | ✅ |
| `npm test` | ✅ 121/121 (12 files) |
| `npm run build:worker` | ✅ |
| e2e on workerd, all specs × 3 viewports | ✅ **191 passed, 0 failed** (31 viewport-specific skips): landing+monitor 47, observe+weather+tracks+api 42, phase6+qa+security 48, reliability+a11y 54 |

### Not done (needs real hardware): `docs/REAL_DEVICE_CHECKLIST.md`
- FPS on named devices.
- Facebook/Messenger in-app browsers.
- VoiceOver/TalkBack spot checks.

### Production verification (https://terra.edrian.dev, 2026-12-13)
| Check | Result |
|---|---|
| `security.spec` (first deploy) | ❌ 21/24: Cloudflare Web Analytics, injected at the edge, was blocked by the CSP. The globe rendered on every globe page, so the Cesium patch ran in Cloudflare's build. **Fixed** by allowing exactly `static.cloudflareinsights.com` and `cloudflareinsights.com` (`2a39150`) |
| `security.spec` (after fix) | ✅ 24/24 |
| `reliability.spec` | ✅ 15/15 |
| `a11y.spec` (axe × 7 pages, focus-not-obscured, pan, divider) | ✅ 39/39 |
| `contrast.mjs` | ✅ 349 undecided elements, all ≥ WCAG 1.4.3 over black and white backdrops |
| CI run 49100149397 (`2a39150`) | ✅ build-test (incl. secrets scan, security spec and contrast on wrangler dev) and backend |

## QA retest · 2026-12-13 · base da54ed3

Local production server, Node 24, Chromium 158 with SwiftShader. Tests used live feeds where available and isolated simulations for outages. No deployment.

- npm ci, npm run typecheck, npm run lint -w apps/web, npm run build and npm run build:worker passed. The final Worker build also rebuilt Next.js after the mobile attribution adjustment.
- npm test passed 126 tests. Six .NET contract comparisons skipped because Docker, .NET and the generated service artifacts were unavailable.
- On the original revision three outage probes failed. All passed after the changes. Direct HTTP checks returned 400 for reversed dates, blank coordinates, empty category, invalid cursors, malformed IDs and invalid longitude bounds. Valid pagination and a dateline-crossing box returned 200. Longitude bounds were already fixed in the base commit.
- Existing Playwright production run excluding the Worker page CSP cases used five workers. 167 passed, 31 skipped by project and three failed. Targeted reruns passed. The keyboard test waits for client-mounted links (3/3), weather probe passed in isolation (2/2) and mobile attribution no longer overlaps warnings (phone and tablet 2/2). The full matrix was not repeated after the last CSS and test changes.
- Six new browser regressions passed across targeted projects, including forced imagery failures, partial feed failure, 7D to 24H switching, empty layers, small screens and attribution focus.
- Wrangler dev used a loopback-only network interface shim because the sandbox cannot enumerate interfaces. All 21 page CSP/header checks passed. Three project runs of the live Worker API assertion failed on upstream DNS (503). Manual checks confirmed nosniff and DENY on both 400 and 503 responses. See K-035.
