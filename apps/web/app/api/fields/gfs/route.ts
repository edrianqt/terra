import { loadGfs } from '@/lib/server/gfs';
import { edgeCached } from '@/lib/server/edgeCache';

/** Latest NOAA GFS 10 m wind (u, v) and 2 m temperature on the native 1° grid, as a compact binary file. */
export async function GET(request: Request) {
  return edgeCached(request, async () => {
    try {
      const r = await loadGfs();
      return new Response(r.value.bytes as BodyInit, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Cache-Control': 'public, max-age=900, s-maxage=1800',
          'X-Terra-Valid-Time': r.value.header.validTime,
          'X-Terra-Stale': String(r.stale),
        },
      });
    } catch (e) {
      return Response.json({ error: 'GFS unavailable', message: (e as Error).message }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  });
}
