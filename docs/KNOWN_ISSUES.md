# KNOWN_ISSUES.md

| ID | Opened | Severity | Issue | Status / next step |
|---|---|---|---|---|
| K-001 | 2026-12-11 | Blocker (release) | GitHub repo `edrianqt/terra` could not be created from the agent session (blocked by an automated safety check). | Owner creates the repo (or explicitly asks the agent to), then push `main` and connect Cloudflare Workers Builds. |
| K-002 | 2026-12-11 | Blocker (Phase 3) | `FIRMS_MAP_KEY` not available. Registration is by email. | Owner requests a free key at https://firms.modaps.eosdis.nasa.gov/api/map_key/ and stores it as a Worker secret. |
| K-003 | 2026-12-11 | Blocker (Phase 6) | Copernicus CDS account + ERA5 licence acceptance needed. | Owner creates the account. Processing runs offline (scripts/), never in the client. |
| K-004 | 2026-12-11 | Risk | Open-Meteo free API is non-commercial only (< 10k calls/day). A portfolio demo qualifies; any commercial use needs a subscription. | Server-side cache; per-coordinate requests only on user selection. |
| K-005 | 2026-12-11 | Risk | CelesTrak 403/blocks on repeat downloads inside its ~2 h update cycle. | Server cache 2 h per group (D-005); stop on non-200. |
| K-006 | 2026-12-11 | Info | PHIVOLCS served an incomplete TLS chain to Node on the first request. | Link-only source; browsers resolve the chain. No machine fetch planned. |
| K-007 | 2026-12-11 | Risk (Phase 3) | Global wind requires GRIB2 decode (NOMADS fixture saved). No decoder chosen yet. | Phase 3: evaluate offline Python (cfgrib/xarray) in `scripts/normalize` vs a JS decoder; write tiled u/v grids + metadata. |
| K-008 | 2026-12-11 | Info | NHC reports 0 active storms (2026-12-11), so live forecast cones cannot be visually verified now. | Use archived NHC GIS fixtures for Phase 4 tests. |
| K-009 | 2026-12-11 | Low | On workerd, OpenNext logs "StaticAssetsIncrementalCache: Failed to set to read-only cache" for each page request. The route-cache key computed at request time doesn't match the build-time key, so static pages are rendered per request (~30 ms) instead of read from assets. Output is correct. | Track the adapter. Optionally add a Cloudflare Cache Rule for HTML. |
| K-010 | 2026-12-11 | Info | Headless CI uses SwiftShader (software WebGL). Imagery takes 15–40 s to appear there, versus about 1 s on real GPUs. Screenshots are taken after a fixed wait. | None needed; real-device checks happen in Phase 8. |
| K-011 | 2026-12-11 | Low | 7-day event payload is ~2.4 MB JSON for earthquakes and ~2.5 MB for EONET (uncompressed). Compression at Cloudflare brings it to a few hundred KB. | Phase 8: measure, then consider field trimming or binary/columnar encoding if mobile timing misses target. |
