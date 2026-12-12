import { cached, fetchUpstream } from '@/lib/server/fetcher';
import { edgeCached } from '@/lib/server/edgeCache';
import { imageryById, latestOf, parseDomains } from '@/lib/imageryCatalog';

/** Available dates (intervals with gaps) for one curated GIBS layer, from its DescribeDomains document. */
export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get('layer') ?? '';
  const def = imageryById[id];
  if (!def) return Response.json({ error: 'unknown layer' }, { status: 400 });
  return edgeCached(request, async () => {
    try {
      const r = await cached(`gibs-domains:${id}`, 3 * 60 * 60_000, async () => {
        const res = await fetchUpstream(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${id}/default/${def.matrix}/all/all.xml`, { accept: 'application/xml' });
        const intervals = parseDomains(await res.text());
        if (!intervals.length) throw new Error('no time domain');
        return { value: intervals, sourceUpdatedAt: null };
      });
      return Response.json({ layer: id, intervals: r.value, latest: latestOf(r.value), stale: r.stale }, { headers: { 'Cache-Control': 'public, max-age=1800, s-maxage=3600' } });
    } catch (e) {
      return Response.json({ error: 'GIBS unavailable', message: (e as Error).message }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  });
}
