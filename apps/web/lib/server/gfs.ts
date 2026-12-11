import { decodeGrib2, type GribMessage } from './grib2';
import { cached, fetchUpstream } from './fetcher';
import { encodeFields, type FieldHeader } from '@/lib/fieldsFormat';

const H = 3_600_000;
/** NOMADS usually completes the 1° files ~3.5–5 h after the cycle; we wait 5 h, then fall back one cycle. */
const AVAILABILITY_LAG_H = 5;

/** Most recent GFS cycles likely complete at `now`, newest first. */
export function candidateRuns(now: number, n = 3): Date[] {
  const t = now - AVAILABILITY_LAG_H * H;
  const cycle = Math.floor(t / (6 * H)) * 6 * H;
  return Array.from({ length: n }, (_, i) => new Date(cycle - i * 6 * H));
}

/** Forecast hour (3-hourly output) whose valid time is closest to `now`. */
export function forecastHourFor(run: Date, now: number): number {
  const fh = Math.round((now - run.getTime()) / (3 * H)) * 3;
  return Math.max(0, Math.min(120, fh));
}

export function nomadsUrl(run: Date, fh: number): string {
  const ymd = run.toISOString().slice(0, 10).replaceAll('-', '');
  const hh = run.toISOString().slice(11, 13);
  const f = String(fh).padStart(3, '0');
  return (
    `https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_1p00.pl?dir=%2Fgfs.${ymd}%2F${hh}%2Fatmos&file=gfs.t${hh}z.pgrb2.1p00.f${f}` +
    '&var_UGRD=on&var_VGRD=on&var_TMP=on&lev_10_m_above_ground=on&lev_2_m_above_ground=on'
  );
}

const pick = (ms: GribMessage[], cat: number, num: number, level: number) => {
  const m = ms.find((x) => x.discipline === 0 && x.category === cat && x.number === num && x.surfaceValue === level);
  if (!m) throw new Error(`GRIB field ${cat}.${num} @${level} m missing`);
  if (m.ni !== 360 || m.nj !== 181 || m.lat1 !== 90 || m.lon1 !== 0 || m.di !== 1) throw new Error('unexpected GFS grid');
  return m;
};

/** Build the binary field file from a NOMADS GRIB2 response (u10, v10 in m/s; t2m converted K → °C, labelled). */
export function buildGfsFields(grib: Uint8Array, sourceUrl: string, fetchedAt: string): { bytes: Uint8Array; header: FieldHeader } {
  const ms = decodeGrib2(grib);
  const u = pick(ms, 2, 2, 10);
  const v = pick(ms, 2, 3, 10);
  const t = pick(ms, 0, 0, 2);
  if (u.validTime !== v.validTime || u.validTime !== t.validTime) throw new Error('fields have different valid times');
  const tc = new Float64Array(t.values.length);
  for (let i = 0; i < tc.length; i++) tc[i] = t.values[i] - 273.15;
  const header: FieldHeader = {
    model: 'NOAA GFS 1.0°',
    source: 'NOAA NCEP via NOMADS',
    sourceUrl,
    refTime: u.refTime,
    validTime: u.validTime,
    forecastHours: u.forecastHours,
    fetchedAt,
    grid: { ni: 360, nj: 181, lat1: 90, lon1: 0, di: 1, dj: 1 },
    vars: [
      { name: 'u10', units: 'm/s', scale: 100, offset: 0 },
      { name: 'v10', units: 'm/s', scale: 100, offset: 0 },
      { name: 't2m', units: '°C', scale: 100, offset: 0, note: 'converted from K (GRIB) by subtracting 273.15' },
    ],
  };
  return { bytes: encodeFields(header, [u.values, v.values, tc]), header };
}

export async function loadGfs(now = Date.now()) {
  return cached('gfs:latest', 60 * 60_000, async () => {
    let lastErr: unknown;
    for (const run of candidateRuns(now)) {
      const url = nomadsUrl(run, forecastHourFor(run, now));
      try {
        const res = await fetchUpstream(url, { timeoutMs: 25_000, retries: 1, accept: 'application/octet-stream' });
        const buf = new Uint8Array(await res.arrayBuffer());
        const built = buildGfsFields(buf, url, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
        return { value: built, sourceUpdatedAt: built.header.refTime };
      } catch (e) {
        lastErr = e; // run not yet published (404) or bad payload → try the previous cycle
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  });
}
