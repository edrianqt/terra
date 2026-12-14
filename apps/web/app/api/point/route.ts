import { z } from 'zod';
import { loadPoint } from '@/lib/server/point';

const coordinate = z.string().trim().min(1).pipe(z.coerce.number());
const Q = z.object({ lon: coordinate.pipe(z.number().min(-180).max(180)), lat: coordinate.pipe(z.number().min(-90).max(90)) });

export async function GET(request: Request) {
  const q = Q.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return Response.json({ error: 'invalid query: lon in [-180,180], lat in [-90,90] required' }, { status: 400 });
  try {
    const { value: data, stale, fetchedAt } = await loadPoint(q.data.lon, q.data.lat);
    return Response.json({ data, stale, fetchedAt: new Date(fetchedAt).toISOString() }, { headers: { 'Cache-Control': stale ? 'no-store' : 'public, max-age=300' } });
  } catch (e) {
    return Response.json({ error: 'Open-Meteo unavailable', message: (e as Error).message }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
