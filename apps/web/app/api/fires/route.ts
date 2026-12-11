import { firmsConfigured, loadFirms, FIRMS_SOURCE } from '@/lib/server/firms';

export async function GET() {
  if (!firmsConfigured()) {
    return Response.json(
      { available: false, reason: 'NASA FIRMS hotspots need a MAP_KEY, which is not configured yet.', data: [] },
      { headers: { 'Cache-Control': 'public, max-age=300' } },
    );
  }
  try {
    const r = await loadFirms(1);
    return Response.json(
      { available: true, source: `NASA FIRMS ${FIRMS_SOURCE}`, fetchedAt: new Date(r.fetchedAt).toISOString(), sourceUpdatedAt: r.sourceUpdatedAt, stale: r.stale, rejected: r.value.rejected, data: r.value.hotspots },
      { headers: { 'Cache-Control': 'public, max-age=600' } },
    );
  } catch (e) {
    return Response.json({ available: false, reason: `FIRMS unavailable: ${(e as Error).message}`, data: [] }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
