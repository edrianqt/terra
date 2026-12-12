import { z } from 'zod';
import { cached, fetchUpstream } from './fetcher';

/** CelesTrak groups TERRA tracks. Each group is downloaded at most once per 2 h (CelesTrak update cadence; repeat downloads can get the IP blocked). */
import { SAT_GROUPS, type SatGroup } from '@/lib/tracksMeta';
export { SAT_GROUPS, type SatGroup };

const num = z.union([z.number(), z.string().regex(/^-?[\d.]+(e-?\d+)?$/i).transform(Number)]);
export const Omm = z.object({
  OBJECT_NAME: z.string(),
  OBJECT_ID: z.string(),
  EPOCH: z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?$/),
  MEAN_MOTION: num,
  ECCENTRICITY: num,
  INCLINATION: num,
  RA_OF_ASC_NODE: num,
  ARG_OF_PERICENTER: num,
  MEAN_ANOMALY: num,
  EPHEMERIS_TYPE: num,
  CLASSIFICATION_TYPE: z.string(),
  NORAD_CAT_ID: z.number().int().positive(),
  ELEMENT_SET_NO: num,
  REV_AT_EPOCH: num,
  BSTAR: num,
  MEAN_MOTION_DOT: num,
  MEAN_MOTION_DDOT: num,
});
export type Omm = z.infer<typeof Omm>;
export type TrackedSat = Omm & { GROUP: SatGroup };

export function parseGroup(json: unknown, group: SatGroup): { sats: TrackedSat[]; rejected: number } {
  if (!Array.isArray(json)) throw new Error('CelesTrak response is not an array');
  const sats: TrackedSat[] = [];
  let rejected = 0;
  for (const r of json) {
    const p = Omm.safeParse(r);
    // MEAN_MOTION < 0.5 rev/day would be beyond SGP4/SDP4 sensible use for our display; ECC must be < 1.
    if (p.success && p.data.ECCENTRICITY < 1 && p.data.MEAN_MOTION > 0.5) sats.push({ ...p.data, GROUP: group });
    else rejected++;
  }
  return { sats, rejected };
}

/** After a failed download, don't contact CelesTrak again for this long (per isolate). */
export const FAILURE_BACKOFF_MS = 5 * 60_000;
const lastFailure = new Map<SatGroup, { at: number; message: string }>();

export async function loadGroup(group: SatGroup, now = Date.now()) {
  return cached(`celestrak:${group}`, 2 * 60 * 60_000, async () => {
    const f = lastFailure.get(group);
    if (f && (now || Date.now()) - f.at < FAILURE_BACKOFF_MS) throw new Error(`${f.message} (backing off, retry after ${new Date(f.at + FAILURE_BACKOFF_MS).toISOString().slice(11, 16)}Z)`);
    const res = await fetchUpstream(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`, { timeoutMs: 20_000, retries: 0 }).catch((e: Error) => {
      lastFailure.set(group, { at: Date.now(), message: e.message });
      throw e;
    });
    lastFailure.delete(group);
    const parsed = parseGroup(await res.json(), group);
    const newest = parsed.sats.reduce((m, s) => (s.EPOCH > m ? s.EPOCH : m), '');
    return { value: parsed, sourceUpdatedAt: newest ? newest.slice(0, 19) + 'Z' : null };
  }, { persist: true });
}
