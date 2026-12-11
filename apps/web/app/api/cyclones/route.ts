import { edgeCached } from '@/lib/server/edgeCache';
import { loadIbtracs, loadNhc } from '@/lib/server/cyclones';

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Active tropical cyclone best tracks (IBTrACS ACTIVE, provisional) and NHC active storms. Past positions only — no forecasts. */
export async function GET(request: Request) {
  return edgeCached(request, async () => {
    const [ib, nhc] = await Promise.allSettled([loadIbtracs(), loadNhc()]);
    const body = {
      ibtracs:
        ib.status === 'fulfilled'
          ? { ok: !ib.value.error, stale: ib.value.stale, fetchedAt: iso(ib.value.fetchedAt), sourceUpdatedAt: ib.value.sourceUpdatedAt, rejected: ib.value.value.rejected, storms: ib.value.value.storms, error: ib.value.error }
          : { ok: false, stale: true, fetchedAt: null, sourceUpdatedAt: null, rejected: 0, storms: [], error: String((ib.reason as Error)?.message) },
      nhc:
        nhc.status === 'fulfilled'
          ? { ok: !nhc.value.error, fetchedAt: iso(nhc.value.fetchedAt), storms: nhc.value.value, error: nhc.value.error }
          : { ok: false, fetchedAt: null, storms: [], error: String((nhc.reason as Error)?.message) },
    };
    const down = !body.ibtracs.fetchedAt && !body.nhc.fetchedAt;
    return Response.json(body, { status: down ? 503 : 200, headers: { 'Cache-Control': down ? 'no-store' : 'public, max-age=900, s-maxage=1800' } });
  });
}
