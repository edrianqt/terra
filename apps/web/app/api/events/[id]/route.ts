import { getEvent } from '@/lib/server/events';

export async function GET(_req: Request, ctx: RouteContext<'/api/events/[id]'>) {
  const { id } = await ctx.params;
  if (id.length > 80 || id.includes('%')) return Response.json({ error: 'invalid id' }, { status: 400 });
  const ev = await getEvent(id).catch(() => undefined);
  if (ev === undefined) return Response.json({ error: 'upstream failure' }, { status: 502 });
  if (!ev) return Response.json({ error: 'not found' }, { status: 404 });
  const { data, fetchedAt, stale } = ev;
  const warnings = stale ? [{ provider: data.provider, code: 'stale', message: 'Refresh failed. Showing cached event details.' }] : [];
  return Response.json(
    { data, fetchedAt: new Date(fetchedAt).toISOString().replace(/\.\d{3}Z$/, 'Z'), sourceUpdatedAt: data.updatedAt ?? data.observedAt, stale, nextCursor: null, warnings },
    { headers: { 'Cache-Control': stale ? 'no-store' : 'public, max-age=30, s-maxage=60' } },
  );
}
