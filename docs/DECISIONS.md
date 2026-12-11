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
