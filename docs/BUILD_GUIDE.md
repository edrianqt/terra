Complete flagship build guide \| Version 1.0 \| December 2026

One planet. Millions of signals.

![Global monitor](reference/ui-global-monitor-earthquakes.png)

Original schematic UI reference. Globe grid and sample markers are illustrative, not geographic observations.

A solo-developer implementation specification for Codex or Claude Code. Informational environmental visualization, not an official emergency warning system.

# 01 / Product scope and navigation

Build an interactive planetary monitoring platform combining a geographically accurate Cesium globe, environmental event feeds, satellite imagery, historical playback and scientific analytics. Start with earthquakes and NASA EONET; deliver all remaining modules through explicit phase gates.

## Experience map

  ------------------------------------------------------------------------------------------------------
  Route                               Purpose
  ----------------------------------- ------------------------------------------------------------------
  /                                   Global monitor; layer controls, globe, feed, inspector, timeline

  /observe                            Satellite imagery comparison and date selection

  /analytics                          Regional counts, trends and climate anomalies

  /satellites                         Selected spacecraft and orbit tracks

  /philippines                        Regional presets and official agency links

  /about                              Methodology, licenses, freshness and limitations
  ------------------------------------------------------------------------------------------------------

## Release boundaries

-   MVP: globe, earthquakes, EONET, filters, selection, source links and responsive layout.

-   Flagship: fires, atmospheric fields, cyclone tracks, satellites, imagery comparison, climate and Philippines mode.

-   No earthquake prediction, evacuation routing, emergency dispatch or unverified warnings. No user accounts required initially.

## Success criteria

A visitor can locate an event, understand what was measured and when, inspect its source, change the time window and share the view. All unavailable layers degrade gracefully.

# 02 / Visual system

![Wildfires](reference/ui-global-monitor-wildfires.png)

Original schematic UI reference. Globe grid and sample markers are illustrative, not geographic observations.

  ----------------------------------------------------------------------------------
  Token                               Value / usage
  ----------------------------------- ----------------------------------------------
  Space / panel                       #080E18 / #111D2C

  Signal / data                       #4DE2BD / #438EFF

  Warning / critical                  #FFB547 / #FF5263; not official alert levels

  Text / muted                        #F0F5FA / #8294A8
  ----------------------------------------------------------------------------------

Use a restrained scientific aesthetic: 8px spacing grid, 12px panel radii, sans-serif UI and tabular numerals. Desktop: 240px left rail, flexible globe, 300px inspector. Mobile: full globe with bottom sheet, layer drawer and compact timeline. Never encode magnitude or status by color alone.

# 03 / Visual reference --- atmosphere

![Atmosphere](reference/ui-atmospheric-fields.png)

Original schematic UI reference. Globe grid and sample markers are illustrative, not geographic observations.

Wind particles should follow a sampled vector field, not random animation. Add a units legend, valid forecast time, model run time and play/pause controls. Use a static raster or sampled arrows on low-power devices.

## External design references

Windy --- https://www.windy.com/\
Earth Nullschool --- https://earth.nullschool.net/\
NASA Worldview --- https://worldview.earthdata.nasa.gov/\
USGS map --- https://earthquake.usgs.gov/earthquakes/map/

# 04 / Visual reference --- observation and orbits

![Orbits](reference/ui-satellite-orbital-tracker.png)

Original schematic UI reference. Globe grid and sample markers are illustrative, not geographic observations.

Orbit tracks are calculated from dated orbital elements, not live telemetry. Inspector shows catalog ID, epoch, altitude, prediction time and provider. Observation lab uses synchronized cameras, date controls and a swipe divider for before/after imagery.

Reference: NASA Eyes on the Earth --- https://eyes.nasa.gov/apps/earth/

# 05 / Source registry: event feeds

  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Provider / resource                                                   Integration and validation
  --------------------------------------------------------------------- ---------------------------------------------------------------------------------------------------------------------------------
  USGS GeoJSON\                                                         Recent earthquakes; magnitude, depth km, UTC epoch, event ID. Poll 60--120s; handle revisions.
  https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php         

  NASA EONET\                                                           Open environmental events; preserve geometry history and source links. Poll 15 min.
  https://eonet.gsfc.nasa.gov/docs/v3                                   

  NASA FIRMS\                                                           MAP_KEY; regional CSV; acquisition date/time, confidence, FRP. Hotspot is not confirmed fire. Poll 30--60 min subject to quota.
  https://firms.modaps.eosdis.nasa.gov/api/                             

  NOAA IBTrACS\                                                         Historical best tracks; retain agency, wind averaging convention and units. Not live forecasts.
  https://www.ncei.noaa.gov/products/international-best-track-archive   

  NOAA NHC\                                                             Official forecast products where geographically applicable; preserve issue time and cone semantics.
  https://www.nhc.noaa.gov/gis/                                         

  PAGASA\                                                               Philippine cyclone bulletins; link official source if no authorized machine-readable feed.
  https://www.pagasa.dost.gov.ph/                                       
  -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------

Intervals are proposed defaults, not provider guarantees. Phase 0 must verify access, terms, attribution, quotas, schema and actual update cadence.

# 06 / Source registry: imagery and scientific fields

  -----------------------------------------------------------------------------------------------------------------------------------
  Provider                                             Use / constraints
  ---------------------------------------------------- ------------------------------------------------------------------------------
  NASA GIBS\                                           WMTS imagery; read capabilities for layer, projection, date and tile matrix.
  https://www.earthdata.nasa.gov/data/tools/gibs       

  Open-Meteo\                                          Point weather forecast, wind, temperature; not a global vector tile feed.
  https://open-meteo.com/en/docs                       

  Open-Meteo marine / air quality\                     Point marine and pollutant forecasts; check usage terms.
  https://open-meteo.com/en/docs/marine-weather-api\   
  https://open-meteo.com/en/docs/air-quality-api       

  NOAA NOMADS\                                         GFS gridded fields; subset GRIB2, decode u/v, time and pressure level.
  https://nomads.ncep.noaa.gov/                        

  Copernicus CDS\                                      Historical climate grids; account and dataset terms; offline processing.
  https://cds.climate.copernicus.eu/                   

  CelesTrak\                                           GP orbital elements; cache and respect access policy.
  https://celestrak.org/                               

  Natural Earth\                                       Country boundaries; generalized, not legal boundary authority.
  https://www.naturalearthdata.com/                    

  Cesium ion / GEBCO\                                  Optional terrain and bathymetry; verify quotas and attribution.
  https://cesium.com/platform/cesium-ion/\             
  https://www.gebco.net/                               
  -----------------------------------------------------------------------------------------------------------------------------------

# 07 / Architecture and repository

Provider APIs → scheduled ingestion → validation and normalization → PostGIS/cache → ASP.NET Core REST + SignalR → Next.js / CesiumJS. Stream authorized imagery directly rather than storing global tiles. Use Next.js server routes for the MVP, then migrate ingestion and persistence to .NET without changing the frontend contract.

## Stack

Next.js, TypeScript, Tailwind, Radix, CesiumJS/Resium, Zustand, TanStack Query, ECharts, GSAP; ASP.NET Core, EF Core, NetTopologySuite, PostgreSQL/PostGIS, BackgroundService, SignalR; Python, xarray, NumPy, GDAL; Playwright, Vitest, xUnit, GitHub Actions.

## Repository

apps/web/{app,components/globe,layers,dashboard,analytics,timeline,lib,stores}\
apps/api/{Controllers,Providers,Services,BackgroundJobs,Data}\
packages/contracts; packages/geo-utils; scripts/{acquire,normalize,validate}; data/{fixtures,boundaries,sources}; tests; docs; AGENTS.md; PROGRESS.md

## Setup

npx create-next-app@latest apps/web \--typescript \--tailwind \--eslint \--app\
cd apps/web\
npm install cesium resium zustand \@tanstack/react-query echarts echarts-for-react lucide-react zod\
\# Later: dotnet new webapi -o apps/api (run from repository root)

Pin compatible versions and commit lockfiles. Configure CESIUM_BASE_URL and copy Cesium Workers, Assets, Widgets and ThirdParty directories using the installed version's documented paths. Load viewer client-side only; import widgets CSS.

# 08 / Contracts and API design

Canonical event: id, provider, providerId, category, title, geometry (GeoJSON WGS84), observedAt, updatedAt, fetchedAt, validFrom, validTo, magnitude, unit, depthKm, sourceUrl, quality, rawMetadata. Nullable fields remain null. Longitude precedes latitude; UTC ISO 8601 timestamps. Preserve source-specific units and original payload references.

## Persistence

events: unique(provider, provider_id), geometry GiST index, observed_at B-tree. event_observations: event ID, timestamp, geometry, attributes. ingestion_runs: provider, status, counts, error, started/finished. layer_catalog: units, attribution, refresh policy, license, coverage. Use geography for distance and geometry for spatial indexing.

  -------------------------------------------------------------------------------------------
  Endpoint                            Contract
  ----------------------------------- -------------------------------------------------------
  GET /api/events                     bbox, from, to, category, minMagnitude, cursor, limit

  GET /api/events/{id}                Details, observations and source links

  GET /api/layers                     Availability, units, attribution and freshness

  GET /api/weather                    Validated lat/lon, time, variables

  GET /api/analytics                  Region, date range, metric; aggregate counts

  GET /api/imagery/catalog            Layer IDs, available dates, tile metadata

  GET /api/satellites                 Selected catalog IDs, elements and epoch
  -------------------------------------------------------------------------------------------

Return data plus fetchedAt, sourceUpdatedAt, stale, nextCursor and warnings. SignalR sends changed IDs or invalidation notices; clients refetch. Use bounded retries, jitter, timeouts, last-good cache and provider-specific rate limits.

# 09 / Globe and first working release

## Phase 0 --- foundation

-   Create repository, AGENTS.md, source registry, environment template and CI. Check provider endpoints and save dated response fixtures.

-   Verify imagery rights and token restrictions; record failed checks instead of inventing results.

-   Gate: reproducible install, build and provider smoke tests; documented unresolved dependencies.

## Phase 1 --- dashboard and globe

-   Mount one Cesium Viewer; use ellipsoid or licensed terrain; configure imagery, attribution, camera home and request-render mode.

-   Implement layer rail, inspector, timeline, accessible list and responsive mobile sheet. Dispose viewer and listeners on unmount.

-   Gate: desktop/mobile screenshots, no hydration errors, camera navigation and fallback tested.

## Phase 2 --- real events

USGS: https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson\
EONET: https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open

-   Validate responses with Zod; map USGS geometry coordinates and properties; preserve EONET geometry types and timestamps.

-   Use point primitives or clustered data sources, stable IDs, picking and camera fly-to. Filter by magnitude, category and time.

-   Gate: live data and fixtures agree, duplicate updates replace old records, empty/error/stale states work, source links visible.

# 10 / Advanced layers: fires, weather and storms

## Phase 3 --- fires and atmosphere

-   Acquire FIRMS key; request bounded regions and cache CSV; parse UTC acquisition times and confidence. Aggregate at low zoom; display individual detections at high zoom.

-   Point forecasts: Open-Meteo with selected coordinate. Global wind: obtain GFS u/v fields from same run, level and valid time; convert GRIB2 into tiled grids with metadata.

-   Interpolate vector field spatially and temporally; handle longitude wrapping, missing values and poles. Advect particles using frame delta; cap density and pause offscreen.

-   Temperature/precipitation: generate raster tiles with explicit color scale and units. Do not interpolate accumulated precipitation as instantaneous rate.

-   Gate: fixture comparison against source grid, correct units and timestamps, no fabricated live values, mobile fallback.

## Phase 4 --- cyclones and satellites

-   Parse IBTrACS historical tracks; preserve agency and wind convention. Separate observed positions from forecasts; only display official forecast products where available.

-   Handle antimeridian line splitting and missing points. Do not infer forecast cones from historical tracks.

-   Fetch selected CelesTrak GP records; propagate with satellite.js SGP4, convert ECI to Earth-fixed coordinates at UTC time; render sampled orbit and position.

-   Gate: compare sample positions against trusted propagation reference; show element epoch and stale state; test track crossing dateline.

# 11 / Observation, climate and regional intelligence

## Phase 5 --- Earth observation

-   Read GIBS WMTS capabilities; choose compatible projection and date-enabled layers. Show acquisition date and cloud limitations.

-   Implement synchronized before/after camera and swipe slider; use one viewer with imagery split where possible.

-   Timeline uses UTC and distinguishes observation date from forecast validity. Cancel superseded tile requests.

-   Gate: date changes load correct imagery, missing dates display explicit unavailable state, attribution visible.

## Phase 6 --- climate and Philippines

-   Acquire selected Copernicus historical datasets with documented baseline, units and spatial resolution. Compute anomalies against consistent climatology; area-weight latitude grids.

-   Build charts with accessible tables, source notes and downloadable filtered data. Avoid causal claims from simple event counts.

-   Philippines preset: regional extent, local timezone display, PHIVOLCS/PAGASA links and HazardHunterPH reference (https://hazardhunter.georisk.gov.ph/). Do not scrape restricted portals or imply official affiliation.

-   Gate: independently recompute sample statistics; verify region filters and missing-data behavior.

# 12 / Production backend, quality and deployment

## Phase 7 --- persistence

Implement provider adapters and scheduled BackgroundService jobs, transactional upserts, spatial indexes, retention policy and cache. Use migrations and a local PostGIS container. Protect keys server-side; restrict public endpoints and bound bbox/time queries. Test replay, retries and idempotency.

## Phase 8 --- QA

  --------------------------------------------------------------------------------------------------------------------------------------------------------------------------
  Area                                Acceptance target (proposed)
  ----------------------------------- --------------------------------------------------------------------------------------------------------------------------------------
  Performance                         Initial non-map shell \< 250 KB compressed JS target; lazy-load Cesium; 30 FPS mobile / 50 FPS desktop target on named test devices.

  Reliability                         Timeout, 429, malformed payload, empty feed, stale cache, offline and WebGL loss tests.

  Accessibility                       Keyboard navigation, visible focus, accessible event list, reduced motion, WCAG 2.2 AA target.

  Security                            No secrets in client bundle; allowlisted upstream URLs; schema validation; dependency scan; CSP compatible with tiles/workers.

  Geospatial                          Dateline, poles, longitude/latitude order, UTC, units, geometry type and camera selection tests.

  Visual                              Desktop 1440px, tablet 768px, mobile 390px; Facebook/Messenger in-app browser checks on real devices.
  --------------------------------------------------------------------------------------------------------------------------------------------------------------------------

## Phase 9 --- release

Deploy frontend and .NET API to compatible hosts, managed PostGIS if needed. Configure HTTPS, CORS, health checks, logs, backup/restore and usage alerts. Suggested domain terra.edrian.dev. Publish methodology, attribution and limitations; create a portfolio case study with architecture, screenshots and measured performance.

# 13 / Delivery plan and operating constraints

  -----------------------------------------------------------------------------------------------
  Phase                                     Estimate / reasoning
  ----------------------------------------- -----------------------------------------------------
  0--2: foundation, globe, events           7--12 days / Medium--High

  3--4: weather, fire, storms, satellites   10--14 days / High; Extra High for vector rendering

  5--6: imagery, climate, regional mode     10--14 days / High

  7--9: backend, QA, release                9--14 days / Medium--High
  -----------------------------------------------------------------------------------------------

MVP approximately 1--2 weeks; full version roughly 6--10 weeks or longer depending on scientific processing and access. Estimates assume solo AI-assisted development. Free-tier MVP is a target, not a guarantee; imagery, compute, storage, commercial API use and bandwidth can incur charges.

## Engineering references

Cesium documentation: https://cesium.com/learn/cesiumjs-learn/\
Sandcastle examples: https://sandcastle.cesium.com/\
Resium: https://resium.reearth.io/\
Satellite.js: https://github.com/shashwatak/satellite-js\
Deck.gl: https://deck.gl/

## Open blockers

No API requests, license audits, credentials, terrain downloads or implementation tests were performed for this document. Confirm each source in Phase 0. Global wind processing and imagery compatibility are the highest-risk integrations. Visual references are original schematic mockups, not the earlier search-result images or live screenshots.

# 14 / Codex master instruction

Act as a principal full-stack engineer, geospatial visualization specialist, scientific data engineer, UI/UX designer and QA engineer. Read this entire guide and treat it as the project specification. Create AGENTS.md, IMPLEMENTATION_PLAN.md, PROGRESS.md, DECISIONS.md, SOURCE_REGISTRY.md, DATA_VERIFICATION.md, TEST_REPORT.md and KNOWN_ISSUES.md.

-   Begin Phase 0 only. Verify source access, terms, attribution, quotas and actual schemas. Save reproducible fixtures and document missing credentials.

-   Default to one agent; use independent subagents only for genuinely parallel work, maximum two normally and three for final audit. Do not spawn nested agents.

-   Use Medium reasoning for routine work, High for integrations, Extra High for difficult GIS or scientific rendering.

-   Implement phase by phase; inspect actual browser output, run targeted tests, then full phase tests. Never claim a test passed without execution.

-   Preserve all flagship features; do not silently replace scientific fields with decorative animation. Never fabricate data, licenses, predictions or emergency alerts.

-   Keep secrets out of source control. Request approval for network access, paid services and destructive operations.

-   At every gate, report changed files, commands, test results, screenshots, blockers and next steps. Commit reviewed changes.

-   Before release, independently audit frontend, backend, scientific accuracy, licensing, security, accessibility and performance. Resolve critical defects.

Definition of done: all mandatory modules work with verified data or explicitly documented unavailable states; sources and timestamps are visible; deployment and rollback are reproducible; portfolio case study reflects measured results.\
\

