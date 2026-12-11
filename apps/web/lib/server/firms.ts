// NASA FIRMS active-fire hotspots (VIIRS NOAA-20 NRT). Requires FIRMS_MAP_KEY (server-side secret).
// Hotspots are thermal anomalies detected by satellite, not confirmed fires.
// NOTE: parser written to the documented CSV header; not yet verified against a live response (no key) — K-012.
import { cached, fetchUpstream } from './fetcher';

export const FIRMS_SOURCE = 'VIIRS_NOAA20_NRT';
export const FIRMS_HEADER = ['latitude', 'longitude', 'bright_ti4', 'scan', 'track', 'acq_date', 'acq_time', 'satellite', 'instrument', 'confidence', 'version', 'bright_ti5', 'frp', 'daynight'] as const;

export type Hotspot = { lon: number; lat: number; acquiredAt: string; frpMW: number | null; confidence: string; brightnessK: number | null; daynight: string };

export function parseFirmsCsv(csv: string): { hotspots: Hotspot[]; rejected: number } {
  const lines = csv.trim().split(/\r?\n/);
  const head = lines[0]?.split(',') ?? [];
  for (const h of ['latitude', 'longitude', 'acq_date', 'acq_time', 'frp', 'confidence']) if (!head.includes(h)) throw new Error(`FIRMS CSV missing column ${h}`);
  const ix = (k: string) => head.indexOf(k);
  const num = (s: string | undefined) => (s === undefined || s === '' ? null : Number.isFinite(Number(s)) ? Number(s) : null);
  const hotspots: Hotspot[] = [];
  let rejected = 0;
  for (const line of lines.slice(1)) {
    const c = line.split(',');
    const lat = num(c[ix('latitude')]);
    const lon = num(c[ix('longitude')]);
    const d = c[ix('acq_date')];
    const t = (c[ix('acq_time')] ?? '').padStart(4, '0');
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !/^\d{4}-\d\d-\d\d$/.test(d ?? '') || !/^\d{4}$/.test(t)) {
      rejected++;
      continue;
    }
    hotspots.push({
      lon,
      lat,
      acquiredAt: `${d}T${t.slice(0, 2)}:${t.slice(2)}:00Z`,
      frpMW: num(c[ix('frp')]),
      confidence: c[ix('confidence')] ?? '',
      brightnessK: num(c[ix('bright_ti4')]),
      daynight: c[ix('daynight')] ?? '',
    });
  }
  return { hotspots, rejected };
}

export const firmsConfigured = () => !!process.env.FIRMS_MAP_KEY;

export async function loadFirms(days = 1) {
  const key = process.env.FIRMS_MAP_KEY;
  if (!key) throw new Error('FIRMS_MAP_KEY not configured');
  return cached(`firms:world:${days}`, 30 * 60_000, async () => {
    const res = await fetchUpstream(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/${FIRMS_SOURCE}/world/${days}`, { timeoutMs: 30_000, accept: 'text/csv' });
    const parsed = parseFirmsCsv(await res.text());
    const newest = parsed.hotspots.reduce((m, h) => (h.acquiredAt > m ? h.acquiredAt : m), '');
    return { value: parsed, sourceUpdatedAt: newest || null };
  });
}
