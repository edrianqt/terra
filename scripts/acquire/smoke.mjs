#!/usr/bin/env node
// Phase 0 provider smoke test.
// Usage: NODE_USE_ENV_PROXY=1 node scripts/acquire/smoke.mjs
// Writes data/sources/smoke-<UTC date>.json and dated fixtures under data/fixtures/<provider>/.
// Records what actually happened. A failed or skipped check is written as such, never filled in.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const now = new Date();
const day = now.toISOString().slice(0, 10);
const ymd = day.replaceAll('-', '');
const env = process.env;

async function probe(url, opts = {}) {
  // Up to 3 attempts: connection timeouts from some networks are intermittent.
  let r;
  for (let attempt = 1; attempt <= 3; attempt++) {
    r = await probeOnce(url, opts);
    r.attempts = attempt;
    if (r.status !== null) return r;
    await new Promise((res) => setTimeout(res, 1000 * attempt + Math.random() * 500));
  }
  return r;
}

async function probeOnce(url, { maxBytes = 25_000_000, headers = {} } = {}) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'TERRA-phase0-smoke/1.0 (+https://edrian.dev)', Origin: 'https://terra.edrian.dev', ...headers },
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      ok: res.ok,
      status: res.status,
      ms: Math.round(performance.now() - t0),
      bytes: buf.length,
      contentType: res.headers.get('content-type'),
      cors: res.headers.get('access-control-allow-origin'),
      cacheControl: res.headers.get('cache-control'),
      lastModified: res.headers.get('last-modified'),
      body: buf.subarray(0, maxBytes),
    };
  } catch (e) {
    return { ok: false, status: null, ms: Math.round(performance.now() - t0), error: String(e?.cause?.message ?? e?.message ?? e) };
  } finally {
    clearTimeout(timer);
  }
}

async function save(provider, name, data) {
  const file = join(root, 'data', 'fixtures', provider, `${day}_${name}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 1));
  return file.replace(root + '/', '');
}

const strip = ({ body, ...r }) => r;
const results = [];
async function check(id, url, fn, opts) {
  const r = await probe(url, opts);
  const entry = { id, url: url.replace(/[A-Za-z0-9]{32}/, '<MAP_KEY>'), ...strip(r) };
  if (r.ok && fn) {
    try {
      Object.assign(entry, await fn(r.body, r));
    } catch (e) {
      entry.ok = false;
      entry.validationError = String(e.message ?? e);
    }
  }
  results.push(entry);
  console.log(`${entry.ok ? 'PASS' : 'FAIL'} ${id} ${entry.status ?? ''} ${entry.ms}ms ${entry.error ?? entry.validationError ?? entry.summary ?? ''}`);
  return entry;
}
function skip(id, reason) {
  results.push({ id, ok: null, skipped: reason });
  console.log(`SKIP ${id} ${reason}`);
}
const json = (b) => JSON.parse(b.toString('utf8'));

// ---------- Event feeds ----------
await check('usgs.all_day', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson', async (b) => {
  const d = json(b);
  const f = d.features[0];
  if (d.type !== 'FeatureCollection') throw new Error('not a FeatureCollection');
  if (f && (f.geometry.type !== 'Point' || f.geometry.coordinates.length !== 3)) throw new Error('unexpected geometry');
  return {
    summary: `${d.features.length} events, generated ${new Date(d.metadata.generated).toISOString()}`,
    schema: { metadata: Object.keys(d.metadata), properties: f ? Object.keys(f.properties) : [], coordinates: '[lon, lat, depthKm]' },
    fixture: await save('usgs', 'all_day.geojson', d),
    sample: f ? { id: f.id, mag: f.properties.mag, magType: f.properties.magType, time: f.properties.time, updated: f.properties.updated, coords: f.geometry.coordinates } : null,
  };
});
await check('usgs.all_week', 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson', async (b) => {
  const d = json(b);
  return { summary: `${d.features.length} M2.5+ events in 7 days`, fixture: await save('usgs', '2.5_week.geojson', d) };
});
await check('eonet.events.open', 'https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open', async (b) => {
  const d = json(b);
  const types = {};
  const cats = {};
  for (const f of d.features) {
    types[f.geometry.type] = (types[f.geometry.type] ?? 0) + 1;
    for (const c of f.properties.categories) cats[c.id] = (cats[c.id] ?? 0) + 1;
  }
  const f = d.features[0];
  return {
    summary: `${d.features.length} open features; geometry ${JSON.stringify(types)}`,
    categories: cats,
    schema: { properties: f ? Object.keys(f.properties) : [] },
    fixture: await save('eonet', 'events_open.geojson', d),
  };
});
await check('eonet.events.json', 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=50', async (b) => {
  const d = json(b);
  const multi = d.events.filter((e) => e.geometry.length > 1).length;
  return { summary: `${d.events.length} events (limit 50), ${multi} with geometry history`, fixture: await save('eonet', 'events_open_50.json', d) };
});
await check('eonet.categories', 'https://eonet.gsfc.nasa.gov/api/v3/categories', async (b) => {
  const d = json(b);
  return { summary: d.categories.map((c) => c.id).join(','), fixture: await save('eonet', 'categories.json', d) };
});
await check('eonet.sources', 'https://eonet.gsfc.nasa.gov/api/v3/sources', async (b) => {
  const d = json(b);
  return { summary: `${d.sources.length} sources`, fixture: await save('eonet', 'sources.json', d) };
});
if (env.FIRMS_MAP_KEY) {
  await check('firms.area', `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${env.FIRMS_MAP_KEY}/VIIRS_NOAA20_NRT/116,4,127,21/1`, async (b) => {
    const t = b.toString('utf8');
    return { summary: `${t.split('\n').length - 2} rows; header ${t.split('\n')[0]}`, fixture: await save('firms', 'ph_viirs_noaa20_1d.csv', t) };
  });
} else {
  skip('firms.area', 'FIRMS_MAP_KEY not set — credential required (https://firms.modaps.eosdis.nasa.gov/api/map_key/)');
}
await check('firms.api_root', 'https://firms.modaps.eosdis.nasa.gov/api/', async (_b, r) => ({ summary: `reachable (${r.contentType})` }), { maxBytes: 0 });
await check('nhc.current_storms', 'https://www.nhc.noaa.gov/CurrentStorms.json', async (b) => {
  const d = json(b);
  return { summary: `${d.activeStorms?.length ?? 0} active NHC storms`, fixture: await save('nhc', 'CurrentStorms.json', d) };
});
await check('ibtracs.active_csv', 'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.ACTIVE.list.v04r01.csv', async (b) => {
  const t = b.toString('utf8');
  const lines = t.split('\n');
  return { summary: `${lines.length - 3} rows; ${lines[0].split(',').length} columns`, header: lines[0].split(',').slice(0, 24), units: lines[1].split(',').slice(0, 24), fixture: await save('ibtracs', 'ACTIVE_head.csv', lines.slice(0, 400).join('\n')) };
});
await check('ibtracs.last3years_csv', 'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.last3years.list.v04r01.csv', async (_b, r) => ({ summary: `${(r.bytes / 1e6).toFixed(1)} MB`, lastModified: r.lastModified }), { maxBytes: 0 });
await check('pagasa.home', 'https://www.pagasa.dost.gov.ph/', async (_b, r) => ({ summary: `reachable (${r.contentType}); no documented public machine-readable cyclone feed found — link only` }), { maxBytes: 0 });
await check('phivolcs.home', 'https://www.phivolcs.dost.gov.ph/', async (_b, r) => ({ summary: `reachable (${r.contentType}) — link only` }), { maxBytes: 0 });
await check('hazardhunter.home', 'https://hazardhunter.georisk.gov.ph/', async (_b, r) => ({ summary: `reachable (${r.contentType}) — link only` }), { maxBytes: 0 });

// ---------- Imagery & fields ----------
const WANT = [
  'VIIRS_NOAA20_CorrectedReflectance_TrueColor', 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
  'MODIS_Terra_CorrectedReflectance_TrueColor', 'MODIS_Aqua_CorrectedReflectance_TrueColor', 'BlueMarble_ShadedRelief_Bathymetry',
  'BlueMarble_NextGeneration', 'VIIRS_Black_Marble', 'IMERG_Precipitation_Rate', 'GHRSST_L4_MUR25_Sea_Surface_Temperature',
  'MODIS_Combined_Value_Added_AOD', 'Coastlines_15m', 'Reference_Features_15m', 'Reference_Labels_15m',
];
await check('gibs.wmts_capabilities_3857', 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/WMTSCapabilities.xml', async (b) => {
  const xml = b.toString('utf8');
  const layers = {};
  for (const block of xml.split('<Layer>').slice(1)) {
    const id = block.match(/<ows:Identifier>([^<]+)<\/ows:Identifier>/)?.[1];
    if (!WANT.includes(id)) continue;
    layers[id] = {
      formats: [...block.matchAll(/<Format>([^<]+)<\/Format>/g)].map((m) => m[1]),
      tileMatrixSet: block.match(/<TileMatrixSet>([^<]+)<\/TileMatrixSet>/)?.[1],
      timeDefault: block.match(/<Default>([^<]+)<\/Default>/)?.[1] ?? null,
      timeExtent: [...block.matchAll(/<Value>([^<]+)<\/Value>/g)].map((m) => m[1]).slice(-2),
      resourceUrl: block.match(/template="([^"]+)"/)?.[1],
    };
  }
  const missing = WANT.filter((w) => !layers[w]);
  return { summary: `${(b.length / 1e6).toFixed(1)} MB; ${Object.keys(layers).length}/${WANT.length} wanted layers present`, missingLayers: missing, layers, fixture: await save('gibs', 'capabilities_3857_subset.json', layers) };
});
await check('gibs.tile_truecolor', `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/2/1/3.jpg`, async (b, r) => ({ summary: `${r.contentType} ${b.length} bytes` }));
await check('gibs.tile_bluemarble', 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/1/0/1.jpeg', async (b, r) => ({ summary: `${r.contentType} ${b.length} bytes` }));
await check('openmeteo.forecast', 'https://api.open-meteo.com/v1/forecast?latitude=14.5995&longitude=120.9842&current=temperature_2m,wind_speed_10m,wind_direction_10m,precipitation,pressure_msl&hourly=temperature_2m&forecast_days=1&timezone=UTC', async (b) => {
  const d = json(b);
  return { summary: `current @ ${d.current.time} UTC, units ${JSON.stringify(d.current_units)}`, fixture: await save('open-meteo', 'forecast_manila.json', d) };
});
await check('openmeteo.marine', 'https://marine-api.open-meteo.com/v1/marine?latitude=14.0&longitude=121.0&current=wave_height,wave_direction,wave_period,sea_surface_temperature&timezone=UTC', async (b) => {
  const d = json(b);
  return { summary: `current @ ${d.current?.time}; units ${JSON.stringify(d.current_units)}`, fixture: await save('open-meteo', 'marine_ph.json', d) };
});
await check('openmeteo.air_quality', 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=14.5995&longitude=120.9842&current=pm2_5,pm10,us_aqi,european_aqi&timezone=UTC', async (b) => {
  const d = json(b);
  return { summary: `current @ ${d.current?.time}; units ${JSON.stringify(d.current_units)}`, fixture: await save('open-meteo', 'air_quality_manila.json', d) };
});
await check('nomads.gfs_dir', `https://nomads.ncep.noaa.gov/pub/data/nccf/com/gfs/prod/gfs.${ymd}/`, async (b) => {
  const runs = [...b.toString('utf8').matchAll(/href="(\d\d)\/"/g)].map((m) => m[1]);
  return { summary: `runs available today: ${runs.join(',') || 'none listed'}`, runs };
});
const nomadsRun = results.at(-1).runs?.[0] ?? '00';
await check('nomads.gfs_filter_10m_uv', `https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_1p00.pl?dir=%2Fgfs.${ymd}%2F${nomadsRun}%2Fatmos&file=gfs.t${nomadsRun}z.pgrb2.1p00.f000&var_UGRD=on&var_VGRD=on&lev_10_m_above_ground=on`, async (b) => {
  const magic = b.subarray(0, 4).toString('latin1');
  if (magic !== 'GRIB') throw new Error(`expected GRIB magic, got ${JSON.stringify(magic)}`);
  return { summary: `GRIB2 ${b.length} bytes (run ${ymd} ${nomadsRun}Z, f000, 10 m U/V, 1.0°)`, fixture: await save('nomads', `gfs_${nomadsRun}z_f000_10m_uv_1p00.grib2`, b) };
});
await check('copernicus.cds_catalogue', 'https://cds.climate.copernicus.eu/api/catalogue/v1/collections/reanalysis-era5-single-levels-monthly-means', async (b) => {
  const d = json(b);
  return { summary: `${d.title ?? d.id}; licence ${JSON.stringify(d.links?.filter((l) => l.rel === 'license').map((l) => l.title ?? l.href))}` };
});
if (!env.CDS_API_KEY) skip('copernicus.cds_retrieve', 'CDS_API_KEY not set — account and dataset licence acceptance required');
await check('celestrak.stations', 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json', async (b) => {
  const d = json(b);
  const iss = d.find((s) => s.NORAD_CAT_ID === 25544);
  return { summary: `${d.length} GP records; ISS epoch ${iss?.EPOCH}`, schema: Object.keys(d[0]), fixture: await save('celestrak', 'stations_gp.json', d) };
});
await check('celestrak.weather', 'https://celestrak.org/NORAD/elements/gp.php?GROUP=weather&FORMAT=json', async (b) => {
  const d = json(b);
  return { summary: `${d.length} GP records`, fixture: await save('celestrak', 'weather_gp.json', d) };
});
await check('celestrak.resource', 'https://celestrak.org/NORAD/elements/gp.php?GROUP=resource&FORMAT=json', async (b) => {
  const d = json(b);
  return { summary: `${d.length} GP records (Earth resources)`, fixture: await save('celestrak', 'resource_gp.json', d) };
});
await check('naturalearth.countries_110m', 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson', async (b) => {
  const d = json(b);
  return { summary: `${d.features.length} countries (1:110m)`, bytes: b.length };
});
if (!env.CESIUM_ION_TOKEN) skip('cesium.ion', 'CESIUM_ION_TOKEN not set — optional; app uses ellipsoid + GIBS imagery without it');
await check('gebco.wms_capabilities', 'https://wms.gebco.net/mapserv?request=GetCapabilities&service=WMS&version=1.3.0', async (b) => {
  const t = b.toString('utf8');
  const layers = [...t.matchAll(/<Name>([^<]+)<\/Name>/g)].map((m) => m[1]).slice(0, 12);
  return { summary: `WMS layers: ${layers.join(', ')}` };
});

const report = {
  generatedAt: now.toISOString(),
  node: process.version,
  passed: results.filter((r) => r.ok === true).length,
  failed: results.filter((r) => r.ok === false).length,
  skipped: results.filter((r) => r.ok === null).length,
  results,
};
const out = join(root, 'data', 'sources', `smoke-${day}.json`);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(report, null, 2));
console.log(`\n${report.passed} passed, ${report.failed} failed, ${report.skipped} skipped → ${out.replace(root + '/', '')}`);
