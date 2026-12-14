import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as detailRoute } from '@/app/api/events/[id]/route';
import { GET as events } from '@/app/api/events/route';
import { GET as point } from '@/app/api/point/route';
import { loadUsgs } from '@/lib/server/events';
import { __resetCache } from '@/lib/server/fetcher';
import { fixture } from './helpers';

const request = (path: string) => new Request('https://example.org/api/' + path);
const detail = (id: string) => detailRoute(request('events/' + encodeURIComponent(id)), { params: Promise.resolve({ id }) });
const outage = () => vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));

beforeEach(() => {
  __resetCache();
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('distinguishes unavailable feeds from unknown IDs', async () => {
  outage();
  expect((await detail('usgs:example123')).status).toBe(502);
});

it('preserves the original timestamp and flags cached detail after refresh failure', async () => {
  vi.stubGlobal('fetch', async () => Response.json(fixture('usgs', 'all_day.geojson')));
  const day = await loadUsgs('day');
  const id = day.value.events[0].id;
  const fresh = await (await detail(id)).json();
  vi.setSystemTime(Date.now() + 120_000);
  outage();
  const r = await detail(id);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect(await r.json()).toMatchObject({ stale: true, fetchedAt: fresh.fetchedAt, warnings: [{ code: 'stale' }] });
});

it('flags expired point readings if weather and air both fail', async () => {
  vi.stubGlobal('fetch', async (url: string) => Response.json(fixture('open-meteo', url.includes('air-quality') ? 'point_aq.json' : 'point_current.json')));
  const req = request('point?lon=0&lat=0');
  expect((await point(req)).status).toBe(200);
  vi.setSystemTime(Date.now() + 20 * 60_000);
  outage();
  const r = await point(req);
  expect(r.headers.get('cache-control')).toBe('no-store');
  expect((await r.json()).stale).toBe(true);
});

it.each(['category=', 'category=,,,', 'bbox=181,0,1,4', 'bbox=1,0,-181,4', 'cursor=!!!', 'cursor=LTE',
  'from=2026-12-12T00:00:00Z&to=2026-12-01T00:00:00Z'])('rejects invalid events input %s before fetching', async (query) => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect((await events(request('events?' + query))).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects blank coordinates and malformed event IDs', async () => {
  expect((await point(request('point?lon=&lat=%20'))).status).toBe(400);
  expect((await detail('%')).status).toBe(400);
});
