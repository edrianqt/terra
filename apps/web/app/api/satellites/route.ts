import { edgeCached } from '@/lib/server/edgeCache';
import { loadGroup, SAT_GROUPS, type SatGroup, type TrackedSat } from '@/lib/server/satellites';

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Orbital elements (OMM) for the tracked CelesTrak groups. Positions are computed in the browser with SGP4. */
export async function GET(request: Request) {
  return edgeCached(request, async () => {
    const groups = Object.keys(SAT_GROUPS) as SatGroup[];
    const results = await Promise.allSettled(groups.map(loadGroup));
    const seen = new Set<number>();
    const sats: TrackedSat[] = [];
    const status = results.map((r, i) => {
      if (r.status === 'rejected') return { group: groups[i], ok: false, count: 0, fetchedAt: null, sourceUpdatedAt: null, stale: true, error: String((r.reason as Error)?.message ?? r.reason) };
      for (const s of r.value.value.sats) {
        if (seen.has(s.NORAD_CAT_ID)) continue;
        seen.add(s.NORAD_CAT_ID);
        sats.push(s);
      }
      return { group: groups[i], ok: !r.value.error, count: r.value.value.sats.length, fetchedAt: iso(r.value.fetchedAt), sourceUpdatedAt: r.value.sourceUpdatedAt, stale: r.value.stale, error: r.value.error };
    });
    const allDown = status.every((s) => !s.fetchedAt);
    return Response.json(
      { data: sats, groups: status, source: 'CelesTrak GP (OMM JSON)', fetchedAt: iso(Date.now()) },
      { status: allDown ? 503 : 200, headers: { 'Cache-Control': allDown ? 'no-store' : 'public, max-age=900, s-maxage=1800' } },
    );
  });
}
