// SGP4 propagation helpers (satellite.js) shared by the globe and tests.
// Positions are calculated from dated orbital elements, not live telemetry.
import { eciToEcf, eciToGeodetic, gstime, json2satrec, propagate, type SatRec } from 'satellite.js';
import type { TrackedSat } from './server/satellites';

export type SatState = { lon: number; lat: number; altKm: number; speedKmS: number; ecfKm: [number, number, number] };

export function toSatrec(s: TrackedSat): SatRec {
  return json2satrec({ ...s, MEAN_MOTION: s.MEAN_MOTION, ECCENTRICITY: s.ECCENTRICITY } as Parameters<typeof json2satrec>[0]);
}

export function stateAt(rec: SatRec, date: Date): SatState | null {
  const pv = propagate(rec, date);
  if (!pv || typeof pv.position !== 'object') return null;
  const g = gstime(date);
  const geo = eciToGeodetic(pv.position, g);
  const ecf = eciToEcf(pv.position, g);
  const v = pv.velocity;
  return {
    lon: (geo.longitude * 180) / Math.PI,
    lat: (geo.latitude * 180) / Math.PI,
    altKm: geo.height,
    speedKmS: Math.hypot(v.x, v.y, v.z),
    ecfKm: [ecf.x, ecf.y, ecf.z],
  };
}

export const periodMin = (s: Pick<TrackedSat, 'MEAN_MOTION'>) => 1440 / Number(s.MEAN_MOTION);
export const epochMs = (s: Pick<TrackedSat, 'EPOCH'>) => Date.parse(s.EPOCH + 'Z');
/** SGP4 error grows ~1–3 km/day from epoch for LEO; we flag elements older than 3 days. */
export const ELEMENTS_STALE_DAYS = 3;

/** One orbit ahead in the Earth-fixed frame (km), sampled every `stepS` seconds. */
export function orbitPath(rec: SatRec, s: Pick<TrackedSat, 'MEAN_MOTION'>, from: Date, stepS = 60): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  const total = periodMin(s) * 60;
  for (let t = 0; t <= total; t += stepS) {
    const st = stateAt(rec, new Date(from.getTime() + t * 1000));
    if (st) out.push(st.ecfKm);
  }
  return out;
}
