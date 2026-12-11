import { cached, fetchUpstream } from '@/lib/server/fetcher';
import { latestDate } from '@/lib/server/gibs';

// Only layers TERRA uses (no open proxy).
const LAYERS: Record<string, string> = { IMERG_Precipitation_Rate: 'GoogleMapsCompatible_Level6' };

export async function GET(request: Request) {
  const layer = new URL(request.url).searchParams.get('layer') ?? '';
  const matrix = LAYERS[layer];
  if (!matrix) return Response.json({ error: 'unknown layer' }, { status: 400 });
  try {
    const r = await cached(`gibs-latest:${layer}`, 60 * 60_000, async () => {
      const res = await fetchUpstream(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${layer}/default/${matrix}/all/all.xml`, { accept: 'application/xml' });
      const date = latestDate(await res.text());
      if (!date) throw new Error('no time domain');
      return { value: date, sourceUpdatedAt: null };
    });
    return Response.json({ layer, date: r.value, matrix, stale: r.stale }, { headers: { 'Cache-Control': 'public, max-age=1800' } });
  } catch (e) {
    return Response.json({ error: 'GIBS unavailable', message: (e as Error).message }, { status: 503 });
  }
}
