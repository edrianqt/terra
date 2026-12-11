# KNOWN_ISSUES.md

| ID | Opened | Severity | Issue | Status / next step |
|---|---|---|---|---|
| K-001 | 2026-12-11 | Resolved | GitHub repo created by the owner (edrianqt/terra); CI green. | — |
| K-002 | 2026-12-11 | Blocker (Phase 3) | `FIRMS_MAP_KEY` not available. Registration is by email. | Owner requests a free key at https://firms.modaps.eosdis.nasa.gov/api/map_key/ and stores it as a Worker secret. |
| K-003 | 2026-12-11 | Blocker (Phase 6) | Copernicus CDS account + ERA5 licence acceptance needed. | Owner creates the account. Processing runs offline (scripts/), never in the client. |
| K-004 | 2026-12-11 | Risk | Open-Meteo free API is non-commercial only (< 10k calls/day). A portfolio demo qualifies; any commercial use needs a subscription. | Server-side cache; per-coordinate requests only on user selection. |
| K-005 | 2026-12-11 | Risk | CelesTrak 403/blocks on repeat downloads inside its ~2 h update cycle. | Server cache 2 h per group (D-005); stop on non-200. |
| K-006 | 2026-12-11 | Info | PHIVOLCS served an incomplete TLS chain to Node on the first request. | Link-only source; browsers resolve the chain. No machine fetch planned. |
| K-007 | 2026-12-11 | Resolved | GRIB2 decoding: in-Worker TypeScript decoder verified against eccodes (D-016). | — |
| K-008 | 2026-12-11 | Info | NHC reports 0 active storms (2026-12-11), so live forecast cones cannot be visually verified now. | Use archived NHC GIS fixtures for Phase 4 tests. |
| K-009 | 2026-12-11 | Low | On workerd, OpenNext logs "StaticAssetsIncrementalCache: Failed to set to read-only cache" for each page request. The route-cache key computed at request time doesn't match the build-time key, so static pages are rendered per request (~30 ms) instead of read from assets. Output is correct. | Track the adapter. Optionally add a Cloudflare Cache Rule for HTML. |
| K-010 | 2026-12-11 | Info | Headless CI uses SwiftShader (software WebGL). Imagery takes 15–40 s to appear there, versus about 1 s on real GPUs. Screenshots are taken after a fixed wait. | None needed; real-device checks happen in Phase 8. |
| K-011 | 2026-12-11 | Low | 7-day event payload is ~2.4 MB JSON for earthquakes and ~2.5 MB for EONET (uncompressed). Compression at Cloudflare brings it to a few hundred KB. | Phase 8: measure, then consider field trimming or binary/columnar encoding if mobile timing misses target. |
| K-012 | 2026-12-11 | Blocker (Phase 3 fires) | FIRMS parser and `/api/fires` are written to the documented VIIRS CSV header and tested only with synthetic rows. Without FIRMS_MAP_KEY there is no live fixture, so the gate's fixture comparison for fires is **not done**. The UI states that the key is missing. | Owner gets a key, then run smoke, save fixture, compare, and set the Worker secret. |
| K-013 | 2026-12-11 | Risk | GFS decode + encode takes ~9.4 ms CPU (Node, sandbox). It runs once per isolate-hour, with a 30 min edge cache. On the Workers Free plan (10 ms CPU), a cold decode could exceed the limit. | Monitor `/api/fields/gfs` errors in Workers observability. If needed, move decoding to a scheduled job writing to R2/KV. |
| K-014 | 2026-12-11 | Info | GFS is a 1° model. Coastal and mountain values at a clicked point can differ from Open-Meteo's higher-resolution blend; the card shows both, side by side. | By design. |
