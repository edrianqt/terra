# DECISIONS.md

Format: ID · date · decision · reason · alternatives.

**D-001 · 2026-12-11 · Next.js 16.5 (App Router) with route handlers for the MVP.** The guide (§07) says to use Next.js server routes first and move ingestion to .NET without changing the frontend contract. The installed `create-next-app@latest` gives Next 16.5.1 + React 19.3 with `cacheComponents` on. That is kept: the docs say both flags become default next major.

**D-002 · 2026-12-11 · CesiumJS used directly; Resium installed but not used for the viewer.** One imperative `Viewer` lives in a client component with explicit `destroy()` in effect cleanup. This is needed because Next 16 keeps hidden routes mounted inside `<Activity>`, and the guide requires disposal on unmount. With thousands of points it also lets layers use `PointPrimitiveCollection` (guide §09 "point primitives") without React reconciliation cost. Resium stays a dependency for simple declarative overlays later, but may be removed if it stays unused.

**D-003 · 2026-12-11 · No Cesium ion in the MVP.** WGS84 ellipsoid + NASA GIBS imagery (open, CORS `*`). Default base: `BlueMarble_ShadedRelief_Bathymetry`, darkened to the visual system. Optional "today" true colour: `VIIRS_NOAA20_CorrectedReflectance_TrueColor` (SNPP ended 2026-11-02). Fallback when GIBS fails: plain ellipsoid colour `#0E1A2A` plus a Natural Earth coastline. Avoids a token, quota and attribution dependency for Phase 1.

**D-004 · 2026-12-11 · Hosting target: Cloudflare Workers via `@opennextjs/cloudflare` 1.20.20 at `terra.edrian.dev`.** Supports Next ≥16.4.5. edrian.dev DNS is already on Cloudflare. Route handlers need a server runtime, so GitHub Pages / static export is ruled out. Phase 9 revisits this for the .NET API + PostGIS.

**D-005 · 2026-12-11 · Server-side caching per provider policy.** Route handlers cache upstream responses with `use cache` + `cacheLife` (USGS 60 s, EONET 15 min, CelesTrak 2 h). CelesTrak blocks repeat downloads inside its update window. The browser never calls CelesTrak directly.

**D-006 · 2026-12-11 · Canonical event id = `${provider}:${providerId}`.** Stable across revisions; matches `unique(provider, provider_id)` in the Phase 7 schema.

**D-007 · 2026-12-11 · Repository location.** The guide asks for a new repo. Creating `edrianqt/terra` from this session was blocked by an automated safety check, so the code lives in a local git repo until the owner creates the GitHub repo. See KNOWN_ISSUES K-001.

**D-008 · 2026-12-11 · Design tokens from guide §02, applied as CSS variables.** Space `#080E18`, panel `#111D2C`, signal `#4DE2BD`, data `#438EFF`, warning `#FFB547`, critical `#FF5263`, text `#F0F5FA`, muted `#8294A8`. 8 px grid, 12 px panel radius, sans-serif UI, tabular numerals. 240 px rail / 300 px inspector desktop. Warning/critical tokens are styling only, **not official alert levels**.

**D-009 · 2026-12-11 · Earthquake encoding.** Size ∝ magnitude (area-proportional) + numeric label in list/inspector + colour ramp by depth (shallow → deep) with legend. Colour is never the only channel. EONET categories use distinct glyph shapes (triangle volcano, diamond storm, square ice, circle fire) plus colour.

**D-010 · 2026-12-11 · Cache Components / PPR turned off (amends D-001).** With `cacheComponents: true`, every prerendered page (even `/_not-found`) hung on the Workers runtime under `@opennextjs/cloudflare` 1.20.20 ("Worker's code had hung"). API routes were unaffected. With the flag off, all routes serve correctly in `wrangler dev` (workerd). The monitor still renders browser-only through React 19.3 `use(browser())` inside `<Suspense>`, with a prerendered static shell. Revisit when the adapter documents Cache Components support.

**D-011 · 2026-12-11 · OpenNext incremental cache = static assets.** Pages are prerendered once and never revalidated, so `staticAssetsIncrementalCache` serves them without KV/R2 bindings (free tier, no extra resources). It does not support the composable cache, so `use cache` stays unused (D-005).

**D-012 · 2026-12-11 · Out-of-range upstream coordinates are rejected, not corrected.** The 2026-12-11 EONET fixture has two such records: `EONET_20386` [189, 7] (an Alaska wildfire) and `EONET_20156` [14, 200]. Wrapping 189 → −171 would still put an Alaska fire near the equator, so any "fix" would fabricate a location. They are left off the map and listed in the API `warnings` and the on-globe notes.

**D-013 · 2026-12-11 · EONET time semantics = interval.** An EONET event is active from its first observation until it is closed (`validFrom` → `validTo`/open). A time window includes an event when the intervals overlap, and playback reveals it at `validFrom`. Filtering by last-observation time alone hid 99.9% of open events (4 of 7,271 in a 7-day window).

**D-014 · 2026-12-11 · Rail toggles are multi-select.** The mockups draw radio dots with one active layer. TERRA keeps the dot style but lets layers combine (monitoring several hazards at once is the main use). "Selected layer" in the inspector is the most recently focused layer.

**D-015 · 2026-12-11 · MVP preview released early at terra.edrian.dev (owner approved).** This is ahead of Phase 9. It uses Cloudflare Workers Builds on `edrianqt/terra` `main`: root directory `/`, build `npm run build:worker`, deploy `npx wrangler deploy --config apps/web/wrangler.jsonc`, Worker name `terra`. Phase 9 still covers health checks, alerting and the rollback runbook.

**D-016 · 2026-12-11 · GRIB2 is decoded in TypeScript on the Worker (resolves K-007).** NOMADS returns GFS 1° fields with complex packing and spatial differencing (template 5.3). `lib/server/grib2.ts` decodes templates 5.0/5.2/5.3 on regular lat/lon grids without bitmaps, and throws on anything else. It matches ECMWF eccodes exactly on two dated fixtures (metadata, sampled values, min/max/mean). Output is a compact binary (`TRF1`: JSON header + int16 u10/v10 at 0.01 m/s and t2m at 0.01 °C), 391 KB raw. No offline pipeline or extra hosting is needed.

**D-017 · 2026-12-11 · Which GFS step is shown.** The newest cycle older than 5 h (NOMADS publication lag), falling back two cycles. The forecast hour is the 3-hourly step nearest to now, so the valid time is within ±1.5 h of the page load. The UI always shows run, forecast hour and valid time, labelled "Model forecast, not observations".

**D-018 · 2026-12-11 · Precipitation = NASA GPM IMERG via GIBS (daily), not GFS.** GFS f000 has no precipitation rate, and an accumulated value would be misleading. IMERG is a satellite-based rate in mm/hr. The legend is sampled from the GIBS colormap `GPM_Precipitation_Rate.xml`, and the date is the latest in the layer's DescribeDomains, which has gaps. Open-Meteo point precipitation is labelled as a 15-min total.

**D-019 · 2026-12-11 · Temperature display.** GFS t2m is converted K → °C (−273.15, stated in the field header) and resampled bilinearly from 1° to 0.5° pixels only for display. The point card reads the 1° grid directly.

**D-020 · 2026-12-11 · Wind rendering.** 2D canvas overlay with particles advected through bilinear u/v. The camera's view-projection matrix is applied per particle, with hemisphere back-face culling. 4,000 particles on desktop, 1,400 on mobile/coarse pointers. Under `prefers-reduced-motion`, static direction ticks every 6° are drawn and redrawn only when Cesium renders. Colours encode speed only.

**D-021 · 2026-12-12 · Satellites are propagated in the browser.** The server only fetches and validates CelesTrak OMM JSON for three groups (stations, weather, resource), each at most once per 2 h (CelesTrak policy), with a 30 min edge cache. The browser runs SGP4 (`satellite.js` 7.2) once per second for ~260 objects and computes the selected satellite's next orbit in the Earth-fixed frame. Positions are always "now" (independent of the event timeline cursor) and labelled as calculated from dated elements, not telemetry. Elements older than 3 days are flagged.

**D-022 · 2026-12-12 · `satellite.js` WASM entry points stubbed for bundling.** v7's main entry re-exports an optional WebAssembly bulk propagator. Its emscripten glue references `node:module` etc. behind a Node check, and the pthreads build made Turbopack hang indefinitely (webpack reported "UnhandledSchemeError: node:module"). `next.config.ts` aliases `#wasm-single-thread`, `#wasm-multi-thread` and the Node built-ins (browser only) to `lib/empty-node.ts`. TERRA uses only the pure-JS SGP4 path.

**D-023 · 2026-12-12 · Cyclones = IBTrACS ACTIVE (provisional best tracks) + NHC status; no forecast cones.** Tracks are split at the antimeridian. The wind source is kept per fix: WMO agency when present, else USA 1-min. All wording says past positions only, no forecast, and points readers to the responsible agencies. NHC cone/forecast geometry is not drawn: none was issued during the build (off-season), so it can't be verified (K-016). EONET severe-storm points stay as a separate symbol in the same layer.

**D-024 · 2026-12-12 · Before/after uses Cesium's split imagery in one viewer.** Each side is a GIBS layer with `splitDirection` LEFT/RIGHT, and `scene.splitPosition` is driven by a draggable divider plus a keyboard-operable range input. One viewer means one camera, so the sides are always in sync with no camera mirroring. Layer catalogue is curated in `lib/imageryCatalog.ts` (7 layers, IDs/matrices verified against capabilities).

**D-025 · 2026-12-12 · Date availability is read live per layer and never guessed.** `/api/imagery/domains` serves each layer's DescribeDomains intervals (3 h cache). Gaps are respected; annual layers accept only their exact dates. Unavailable dates show "No imagery for … Nearest available: …", and no tiles are requested. The default AFTER date is the latest *complete* UTC day: today's daily mosaic is still filling in.

**D-026 · 2026-12-12 · Superseded requests.** Date changes apply after a 250 ms debounce, so fast scrubbing never requests intermediate days. Replacing a side's layer removes the old ImageryLayer, which drops its queued tile requests (tested: a superseded date's request count stops growing).

**D-027 · 2026-12-12 · Ready-made comparisons are visually verified.** Each preset's two dates were checked by downloading and inspecting the actual GIBS tiles before inclusion: Kangaroo Island burn scar (2019-12-14 → 2020-01-12), Indus floods (2022-08-04 → 2022-08-31), Typhoon Odette (2021-12-10 → 2021-12-16), Philippine night lights (2012 → 2016, described neutrally). A unit test asserts every preset date exists in its layer's domain.

**D-028 · 2026-12-12 · Landing "operations room" at `/`; the monitor moves to `/monitor` (owner request, amends the guide's route table).** The scene is an original CSS composition inspired by the owner's reference image: ceiling status display, window wall, balcony light strips, floor pedestal and light beam, a live hologram globe and four glass consoles. Every number and label is live: feed health from the actual providers, GFS run, IBTrACS storm names and winds, USGS 24 h counts and maximum, EONET active counts, CelesTrak object count. There is no "optimal"/"anomalies detected" style copy. Globe callouts are anchored to real coordinates (storms, strongest quake, peak GFS wind) and hide on the far side. Clicking open globe zooms there and opens `/monitor?cam=…`. Clicking a callout or marker opens the monitor with that item selected. Legacy `/` URLs carrying monitor state (`layers`, `sel`, `cam`, `w`, `minmag`, `base`, `wx`) 307-redirect to `/monitor` with their query intact.

**D-029 · 2026-12-12 · Globe teardown is explicit and fault-tolerant.** Client-side navigation away from a globe during a camera flight made `viewer.destroy()` throw ("This object was destroyed"). Cesium's render loop then kept ticking against destroyed objects, which broke the next page ("This page couldn't load"). `dispose()` now cancels flights, stops the render loop, removes TERRA's primitive collections one by one, then destroys the viewer, each step in a guarded block (K-019).

**D-030 · 2026-12-12 · Landing statistics are recomputed, not looked up.** Global mean 2 m temperature (cos-latitude weighted), peak 10 m wind and zonal means are computed in the browser from the GFS field. They are verified against an independent numpy/eccodes recompute on the dated fixture (`scripts/validate/field_stats_reference.py`).

**D-031 · 2026-12-12 · Landing reads EONET counts, not events.** The landing first loaded the full 7-day EONET list (5.5 MB JSON) just to show four counts. It now issues `limit=1` queries per category and reads `total` (a few hundred bytes each). The monitor still loads full events where they are drawn (K-011).

**D-032 · 2026-12-12 · Prerendered pages are served as Workers static assets (QA M1).** `scripts/static-html.mjs` runs after the OpenNext build. It copies the prerendered HTML of the 7 static routes into `.open-next/assets/` (refusing any route not in the prerender manifest) and adds HTML revalidation and security headers to `_headers`. Cloudflare matches assets before invoking the Worker, so page requests no longer run SSR on the Worker; this was the source of intermittent 500s and 503 "1102" resource-limit errors. Client-side navigations to these paths receive HTML and Next.js falls back to a full navigation. Legacy `/?layers=…` links are forwarded client-side by the landing page, because the server redirect can't run for an asset.

**D-033 · 2026-12-12 · Billboard glyphs are passed as data URLs (QA C1).** Cesium keys atlas entries by image URL, so all 7,201 wildfire icons share one texture. A canvas gets a fresh ID per billboard, which cost 7–54 s main-thread stalls each minute. `setEvents` also skips rebuilds when a poll returns identical content.

**D-034 · 2026-12-12 · Shared last-good copies in the Workers Cache API (QA m1).** `cached(…, { persist: true })` for USGS, EONET, IBTrACS and CelesTrak. Every success is written to `caches.default`. A cold isolate reuses a fresh copy without calling upstream, which eases EONET 429s, and falls back to an older copy marked stale when upstream fails.

**D-035 · 2026-12-12 · Accessibility and layout fixes from the QA audit.** Compact `<details>` menu ≤900 px on all pages. Layer drawer is a modal dialog on small screens (focus in/out, Escape, `inert` when closed). Sheet handle labelled by its action, with `aria-expanded` and drag. Skip links to the event list and timeline. Underlined prose links. The event list holds the full window during playback.
