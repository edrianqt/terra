# SOURCE_REGISTRY.md

Every upstream TERRA reads from, with access, terms, attribution, cadence and integration notes.
Status is from the Phase 0 smoke test (`npm run smoke`, report `data/sources/smoke-2026-12-11.json`) run 2026-12-11 ~04:15 UTC.
Polling intervals are TERRA's proposed defaults, not provider guarantees.

Legend: ✅ verified by request · 🔑 needs credential (not verified) · 🔗 link-only · ⏳ later phase

## Event feeds

| ID | Provider / endpoint | Status | Access | Terms & attribution | TERRA cadence | Notes |
|---|---|---|---|---|---|---|
| `usgs` | USGS Earthquake Hazards — `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{all_hour,all_day,2.5_week,…}.geojson` | ✅ 200, CORS `*`, 252 events in all_day | Open, no key | USGS-authored data is U.S. Public Domain. Credit requested: "U.S. Geological Survey". | Poll 60 s (server cache 60 s) | Coordinates `[lon, lat, depthKm]`. `time`/`updated` are epoch ms UTC. Events are **revised** (`updated` changes, `status` automatic→reviewed); upsert by `id`. `ids` lists merged IDs from other networks. |
| `eonet` | NASA EONET v3 — `https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open` | ✅ 200, CORS `*`, 7,989 features / 7,271 events | Open, no key | NASA material, not copyrighted. Acknowledge NASA as the source. Each event carries its own upstream sources (GDACS, IRWIN, JTWC, NATICE, SIVolcano…), which are linked. | Poll 15 min (server cache 15 min) | GeoJSON feed = **one feature per geometry observation**. Group by `id` to keep history. Points have `date`, `magnitudeValue`, `magnitudeUnit` (acres, NM², kts). LineStrings (icebergs) have `geometryDates` and no `date`/`sources`. Open categories on 2026-12-11: wildfires 7,203, seaLakeIce 712, severeStorms 42, volcanoes 32. |
| `firms` | NASA FIRMS area API — `/api/area/csv/{MAP_KEY}/{SOURCE}/{bbox}/{days}` | 🔑 API root ✅ reachable; data not verified (no key) | Free MAP_KEY by email | NASA open data. Limit **5,000 transactions / 10 min per key**; multi-day requests count as multiple. Hotspot ≠ confirmed fire. | 30–60 min, bounded regions | ⏳ Phase 3. Blocked on `FIRMS_MAP_KEY`. |
| `ibtracs` | NOAA NCEI IBTrACS v04r01 CSV — `…/access/csv/ibtracs.{ACTIVE,last3years}.list.v04r01.csv` | ✅ 200, CORS `*`; ACTIVE 40 rows, 174 columns; last3years 11.9 MB | Open | NOAA public data; cite IBTrACS (Knapp et al., 2010) and NOAA NCEI. | Daily | ⏳ Phase 4. Row 2 of the CSV is a units row. Keep `WMO_AGENCY`, `USA_AGENCY`, `TRACK_TYPE`; wind averaging differs by agency. Historical best tracks, **not forecasts**. |
| `nhc` | NOAA NHC — `https://www.nhc.noaa.gov/CurrentStorms.json`, GIS products | ✅ 200; 0 active storms on 2026-12-11 | Open | U.S. Government work, public domain. | 30 min when storms active | ⏳ Phase 4. Atlantic/E. Pacific/C. Pacific only. Preserve issue time and cone semantics. Don't show a cone where NHC has not issued one. |
| `pagasa` | PAGASA — `https://www.pagasa.dost.gov.ph/` | 🔗 ✅ 200 | — | No authorized public machine-readable cyclone feed found. **Link only; do not scrape.** | — | **In use (Phase 6)**: links on `/philippines` (home, severe weather bulletin page; both 200 on 2026-12-12). PAR polygon taken from PAGASA's "Philippine Area of Responsibility" page. |
| `phivolcs` | PHIVOLCS — `https://www.phivolcs.dost.gov.ph/` | 🔗 ✅ 200 on retry (first Node attempt: "unable to verify the first certificate", i.e. an incomplete TLS chain) | — | Link only. | — | **In use (Phase 6)**: links to home and earthquake.phivolcs.dost.gov.ph (200). |
| `hazardhunter` | HazardHunterPH — `https://hazardhunter.georisk.gov.ph/` | 🔗 ✅ 200 | — | Link only; no implied affiliation. | — | **In use (Phase 6)**: link on `/philippines`. |

### Phase 7 ingestion (services/, 2026-12-13)
The .NET ingestion reads the same USGS and EONET endpoints, plus EONET `…/events/geojson?status=closed&days=30` (same host; fixture `data/fixtures/eonet/2026-12-13_events_closed_30d.geojson`, 575 features / 526 events). Requests send `User-Agent: TERRA-Earth-Intelligence/0.7 (+https://terra.edrian.dev/about)`. Cadence and retries are listed in `services/README.md`. No new hosts.

## Imagery & scientific fields

| ID | Provider / endpoint | Status | Access | Terms & attribution | Notes |
|---|---|---|---|---|---|
| `gibs` | NASA GIBS WMTS EPSG:3857 `best` — `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/…` | ✅ capabilities 6.5 MB, 14/14 wanted layers present; tiles 200, CORS `*` | Open, no key | NASA material; acknowledge "Imagery: NASA GIBS / EOSDIS". | Read date availability from capabilities (layer default dates on 2026-12-11 below). |
| `open-meteo` | Open-Meteo forecast / marine / air-quality | ✅ 200, CORS `*` (forecast & AQ needed a retry from the build sandbox) | Open, no key | Data **CC BY 4.0**, attribution required. Free API is **non-commercial only**: < 10,000 calls/day, 5,000/hour, 600/min. | **In use (Phase 3)**: `/api/point` current conditions + air quality on click. Coords rounded to 0.05°, cached 15 min. Units passed through verbatim. |
| `nomads` | NOAA NOMADS GFS — `filter_gfs_1p00.pl` | ✅ GRIB2 156,334 bytes (run 2026-12-11 00Z, f000, 10 m U/V, 1.0°) | Open | U.S. Government public domain. | **In use (Phase 3)**: `/api/fields/gfs` (u10, v10, t2m). Decoded in-Worker (D-016). Cached 1 h per isolate + 30 min edge. Fixtures: f000 u/v, f006 u/v/t + eccodes references. |
| `copernicus` | Copernicus CDS — ERA5 monthly means | ✅ catalogue 200; 🔑 retrieval not verified | Account + licence acceptance | CC-BY; cite C3S/ECMWF. | **Not used.** Owner chose ERA5 via Open-Meteo instead (D-036). The same ERA5 data, no account. |
| `open-meteo-archive` | Open-Meteo Historical Weather API — `https://archive-api.open-meteo.com/v1/archive?…&daily=temperature_2m_mean,precipitation_sum&models=era5&timezone=GMT` | ✅ 200 (2026-12-12), 43 points 1991-01-01 → 2026-11-30 fetched with no gaps | Open, no key | Data **CC BY 4.0**: "Contains modified Copernicus Climate Change Service information" + Open-Meteo.com. Free tier **non-commercial**, < 10,000 calls/day, 5,000/hour, 600/min. Call weight = locations × days/14 × variables/10 (≈ 94 calls per point per variable for 1991→now). | **Offline only (Phase 6).** `scripts/climate/fetch_era5.py` → `data/climate/points/` → `compute_anomalies.py` → static `public/data/climate/ph.json`. Never called at runtime, so not in the Worker allowlist. Fixture `data/fixtures/open-meteo/2026-12-12_archive_era5_manila_2024-04.json`. ERA5 lags ~5 days; rerun monthly to extend. |
| `celestrak` | CelesTrak GP — `gp.php?GROUP={stations,weather,resource}&FORMAT=json` | ✅ 200, CORS `*` (stations, weather, resource) — sandbox connection timed out on first run, passed on rerun | Open, no key | Usage policy: GP data updates ~every 2 h; **repeat downloads within the window can return 403 and get the IP blocked**. Must be cached server-side, one download per cycle per group. | ⏳ Phase 4. OMM JSON (not TLE) supports 6+ digit catalog numbers. |
| `naturalearth` | Natural Earth 1:110m admin-0 (GitHub GeoJSON) | ✅ 177 countries | Open | Public domain. Generalized; **not a legal boundary authority**. | Phase 6 regional filters. |
| `gebco` | GEBCO WMS | ✅ capabilities 200 | Open | Attribution "GEBCO Compilation Group (year) GEBCO Grid". | Optional bathymetry. |
| `cesium-ion` | Cesium ion | 🔑 not configured | Token | Free tier quotas apply. | Optional. MVP uses the WGS84 ellipsoid (no terrain) and GIBS imagery, so no token is needed. |

### GIBS layers (EPSG:3857, from capabilities 2026-12-11)

| Layer | Matrix set | Format | Default date | Latest range |
|---|---|---|---|---|
| VIIRS_NOAA20_CorrectedReflectance_TrueColor | GoogleMapsCompatible_Level9 | jpeg | 2026-12-11 | 2022-01-14 → 2026-12-11 P1D |
| VIIRS_NOAA21_CorrectedReflectance_TrueColor | Level9 | jpeg | 2026-12-11 | 2024-02-29 → 2026-12-11 P1D |
| VIIRS_SNPP_CorrectedReflectance_TrueColor | Level9 | jpeg | **2026-11-02 (ended)** | → 2026-11-02 |
| MODIS_Aqua_CorrectedReflectance_TrueColor | Level9 | jpeg | 2026-12-11 | 2022-04-17 → 2026-12-11 |
| MODIS_Terra_CorrectedReflectance_TrueColor | Level9 | jpeg | 2026-12-02 | → 2026-12-02 |
| BlueMarble_ShadedRelief_Bathymetry | Level8 | jpeg | static | — |
| BlueMarble_NextGeneration | Level8 | jpeg | static | — |
| VIIRS_Black_Marble | Level8 | png | 2016-01-01 | annual 2012, 2016 |
| IMERG_Precipitation_Rate | Level6 | png | 2026-12-09 | → 2026-12-09 |
| GHRSST_L4_MUR25_Sea_Surface_Temperature | Level6 | png | 2026-12-09 | → 2026-12-09 |
| MODIS_Combined_Value_Added_AOD | Level6 | png | 2026-12-09 | → 2026-12-09 |
| Coastlines_15m / Reference_Features_15m / Reference_Labels_15m | Level13 | png | static | — |

Ranges contain gaps (capabilities list several intervals per layer). The app must request only listed dates and show "unavailable" otherwise.

### Phase 3 additions (2026-12-11)
| Layer / endpoint | Notes |
|---|---|
| GIBS `IMERG_Precipitation_Rate` (Level6 png, P1D) | Latest date from `/1.0.0/IMERG_Precipitation_Rate/default/GoogleMapsCompatible_Level6/all/all.xml` (2026-12-09 on 2026-12-11; the domain has gaps). Colormap `colormaps/v1.3/GPM_Precipitation_Rate.xml` (rain and snow 0.1 to ≥53 mm/hr). |
| NASA FIRMS `VIIRS_NOAA20_NRT` world/1 day | Wired (`/api/fires`) but unverified. Blocked on key (K-012). |

### Phase 4 additions (2026-12-12)
| Source | Use | Notes |
|---|---|---|
| CelesTrak GP `GROUP=stations,weather,resource&FORMAT=json` | `/api/satellites` (OMM, validated) | ≤ 1 download / group / 2 h. Browser SGP4 matches Vallado `sgp4` to < 1 m / < 1 mm/s on fixtures (`scripts/validate/sgp4_reference.py`). |
| NOAA NCEI IBTrACS v04r01 `ibtracs.ACTIVE.list.v04r01.csv` | `/api/cyclones` tracks | 2026-12-12: BERTRAND (SI, 23 fixes, peak 89 kt USA), XAVIER (SP, 17 fixes). WMO_WIND blank in provisional rows, so USA_WIND is used and labelled. |
| NOAA NHC `CurrentStorms.json` | `/api/cyclones` status | Empty (off-season). Links only. |
