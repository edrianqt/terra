import { getEvent } from '@/lib/server/events';

export async function GET(_req: Request, ctx: RouteContext<'/api/events/[id]'>) {
  const { id } = await ctx.params;
  const decoded = decodeURIComponent(id);
  if (decoded.length > 80) return Response.json({ error: 'invalid id' }, { status: 400 });
  const ev = await getEvent(decoded).catch(() => undefined);
  if (ev === undefined) return Response.json({ error: 'upstream failure' }, { status: 502 });
  if (!ev) return Response.json({ error: 'not found' }, { status: 404 });
  return Response.json(
    { data: ev, fetchedAt: ev.fetchedAt, sourceUpdatedAt: ev.updatedAt ?? ev.observedAt, stale: false, nextCursor: null, warnings: [] },
    { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=60' } },
  );
}
