import { EventsQuery } from '@terra/contracts';
import { listEvents } from '@/lib/server/events';

export async function GET(request: Request) {
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const q = EventsQuery.safeParse(params);
  if (!q.success) {
    return Response.json({ error: 'invalid query', issues: q.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }, { status: 400 });
  }
  // This adapter uses offsets. The PostGIS adapter has its own opaque cursor format.
  if (q.data.cursor !== undefined) {
    const raw = Buffer.from(q.data.cursor, 'base64url').toString();
    if (!/^(0|[1-9][0-9]*)$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Buffer.from(raw).toString('base64url') !== q.data.cursor)
      return Response.json({ error: 'invalid cursor' }, { status: 400 });
  }
  try {
    const body = await listEvents(q.data);
    const allDown = body.providers.length > 0 && body.providers.every((p) => !p.ok && !p.fetchedAt);
    return Response.json(body, {
      status: allDown ? 503 : 200,
      headers: { 'Cache-Control': allDown || body.stale ? 'no-store' : 'public, max-age=30, s-maxage=60, stale-while-revalidate=300' },
    });
  } catch (e) {
    return Response.json({ error: 'upstream failure', message: (e as Error).message }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
