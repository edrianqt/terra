import { z } from 'zod';
import { cached, fetchUpstream } from './fetcher';

export const IBTRACS_ACTIVE = 'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.ACTIVE.list.v04r01.csv';
export const NHC_CURRENT = 'https://www.nhc.noaa.gov/CurrentStorms.json';

export type TrackPoint = { t: string; lon: number; lat: number; windKt: number | null; windSource: string | null; presMb: number | null; nature: string };
export type Storm = { sid: string; name: string; basin: string; season: number; trackType: string; points: TrackPoint[]; maxWindKt: number | null; latest: TrackPoint };

export { basinName } from '@/lib/tracksMeta';

/** Simple CSV split; IBTrACS fields never contain commas inside quotes for the columns we read. */
const splitCsv = (line: string) => line.split(',');
const n = (s: string | undefined) => {
  const t = (s ?? '').trim();
  return t === '' ? null : Number.isFinite(Number(t)) ? Number(t) : null;
};

/**
 * IBTrACS v04 CSV: row 0 = header, row 1 = units, then one row per fix (usually 3-hourly).
 * Wind: WMO_WIND (from the responsible WMO agency, averaging period differs by agency) when present,
 * else USA_WIND (1-min sustained, US agencies). The source column is kept with each point.
 */
export function parseIbtracs(csv: string): { storms: Storm[]; rejected: number } {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  const h = splitCsv(lines[0]);
  const col = (k: string) => {
    const i = h.indexOf(k);
    if (i < 0) throw new Error(`IBTrACS column ${k} missing`);
    return i;
  };
  const C = { sid: col('SID'), season: col('SEASON'), basin: col('BASIN'), name: col('NAME'), t: col('ISO_TIME'), lat: col('LAT'), lon: col('LON'), ww: col('WMO_WIND'), wp: col('WMO_PRES'), wa: col('WMO_AGENCY'), uw: col('USA_WIND'), up: col('USA_PRES'), nature: col('NATURE'), track: col('TRACK_TYPE') };
  const by = new Map<string, Storm>();
  let rejected = 0;
  for (const line of lines.slice(2)) {
    const c = splitCsv(line);
    const lat = n(c[C.lat]);
    let lon = n(c[C.lon]);
    const t = (c[C.t] ?? '').trim();
    if (lat == null || lon == null || Math.abs(lat) > 90 || lon < -180 || lon > 360 || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t)) {
      rejected++;
      continue;
    }
    if (lon > 180) lon -= 360; // IBTrACS may use 0–360 east longitudes
    const ww = n(c[C.ww]);
    const uw = n(c[C.uw]);
    const agency = (c[C.wa] ?? '').trim();
    const p: TrackPoint = {
      t: t.replace(' ', 'T') + 'Z',
      lon,
      lat,
      windKt: ww ?? uw,
      windSource: ww != null ? `WMO (${agency || 'agency n/a'})` : uw != null ? 'USA (1-min)' : null,
      presMb: n(c[C.wp]) ?? n(c[C.up]),
      nature: (c[C.nature] ?? '').trim(),
    };
    const sid = c[C.sid].trim();
    let s = by.get(sid);
    if (!s) {
      s = { sid, name: c[C.name].trim(), basin: c[C.basin].trim(), season: Number(c[C.season]), trackType: c[C.track].trim(), points: [], maxWindKt: null, latest: p };
      by.set(sid, s);
    }
    s.points.push(p);
  }
  const storms = [...by.values()].map((s) => {
    s.points.sort((a, b) => a.t.localeCompare(b.t));
    s.latest = s.points[s.points.length - 1];
    const w = s.points.map((p) => p.windKt).filter((x): x is number => x != null);
    s.maxWindKt = w.length ? Math.max(...w) : null;
    return s;
  });
  return { storms, rejected };
}

/** NHC CurrentStorms.json — only fields TERRA shows; everything else is ignored. Empty outside the season. */
const NhcStorm = z
  .object({
    id: z.string(),
    name: z.string(),
    classification: z.string().optional(),
    intensity: z.union([z.string(), z.number()]).optional(),
    pressure: z.union([z.string(), z.number()]).optional(),
    latitudeNumeric: z.number().optional(),
    longitudeNumeric: z.number().optional(),
    lastUpdate: z.string().optional(),
    publicAdvisory: z.object({ url: z.string().optional() }).partial().optional(),
  })
  .passthrough();
export const NhcCurrent = z.object({ activeStorms: z.array(NhcStorm) });
export type NhcStorm = z.infer<typeof NhcStorm>;

export async function loadIbtracs() {
  return cached('ibtracs:active', 60 * 60_000, async () => {
    const res = await fetchUpstream(IBTRACS_ACTIVE, { timeoutMs: 20_000, accept: 'text/csv' });
    const parsed = parseIbtracs(await res.text());
    const newest = parsed.storms.reduce((m, s) => (s.latest.t > m ? s.latest.t : m), '');
    return { value: parsed, sourceUpdatedAt: newest || null };
  }, { persist: true });
}

export async function loadNhc() {
  return cached('nhc:current', 30 * 60_000, async () => {
    const res = await fetchUpstream(NHC_CURRENT, { timeoutMs: 15_000 });
    const parsed = NhcCurrent.parse(await res.json());
    return { value: parsed.activeStorms, sourceUpdatedAt: null };
  });
}
