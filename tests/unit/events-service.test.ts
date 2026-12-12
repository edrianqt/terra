import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listEvents, usgsWindowFor } from '@/lib/server/events';
import { __resetCache } from '@/lib/server/fetcher';
import { EventsQuery } from '@terra/contracts';
import { fixture } from './helpers';

const usgs = fixture('usgs', 'all_day.geojson') as { metadata: { generated: number }; features: Array<{ properties: { time: number; mag: number | null; type: string }; geometry: { coordinates: number[] } }> };
const eonet = fixture('eonet', 'events_open.geojson');
const GEN = usgs.metadata.generated;

type Mode = 'ok' | 'fail' | 'empty' | 'malformed' | '429';
let mode: Record<'usgs' | 'eonet', Mode> = { usgs: 'ok', eonet: 'ok' };
const calls: string[] = [];

beforeEach(() => {
  __resetCache();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(GEN + 60_000);
  mode = { usgs: 'ok', eonet: 'ok' };
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    const host = new URL(url).host;
    const which = host.includes('usgs') ? 'usgs' : 'eonet';
    calls.push(which);
    const m = mode[which];
    if (m === 'fail') throw new TypeError('network down');
    if (m === '429') return new Response('slow down', { status: 429 });
    if (m === 'malformed') return Response.json({ hello: 'world' });
    if (m === 'empty') return Response.json(which === 'usgs' ? { ...usgs, features: [] } : { type: 'FeatureCollection', features: [] });
    return Response.json(which === 'usgs' ? usgs : eonet);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const q = (p: Record<string, string> = {}) => EventsQuery.parse(p);
const dayAgo = () => new Date(Date.now() - 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z');

describe('listEvents', () => {
  it('picks the USGS feed window from `from`', () => {
    const now = Date.parse('2026-12-11T00:00:00Z');
    expect(usgsWindowFor(new Date(now - 3_600_000).toISOString(), now)).toBe('day');
    expect(usgsWindowFor(new Date(now - 5 * 86_400_000).toISOString(), now)).toBe('week');
    expect(usgsWindowFor(new Date(now - 20 * 86_400_000).toISOString(), now)).toBe('month');
  });

  it('live data agrees with fixture: earthquake count equals earthquake-type features in the window', async () => {
    const r = await listEvents(q({ category: 'earthquakes', from: dayAgo() }));
    const expected = usgs.features.filter((f) => f.properties.type === 'earthquake' && f.properties.time >= Date.now() - 86_400_000).length;
    expect(r.total).toBe(expected);
    expect(r.providers[0]).toMatchObject({ provider: 'usgs', ok: true, stale: false });
  });

  it('filters by minMagnitude (earthquakes only) and bbox', async () => {
    const r = await listEvents(q({ category: 'earthquakes', from: dayAgo(), minMagnitude: '2.5' }));
    expect(r.data.every((e) => (e.magnitude ?? 0) >= 2.5)).toBe(true);
    const box = await listEvents(q({ category: 'earthquakes', from: dayAgo(), bbox: '-125,32,-114,42' }));
    for (const e of box.data) {
      const [lon, lat] = e.geometry.coordinates as number[];
      expect(lon).toBeGreaterThanOrEqual(-125);
      expect(lon).toBeLessThanOrEqual(-114);
      expect(lat).toBeGreaterThanOrEqual(32);
      expect(lat).toBeLessThanOrEqual(42);
    }
  });

  it('EONET open events are intervals: included when active during the window', async () => {
    const r = await listEvents(q({ category: 'volcanoes', from: dayAgo() }));
    expect(r.total).toBeGreaterThan(0); // open volcanoes last observed months ago are still active
    expect(r.data.every((e) => e.category === 'volcanoes')).toBe(true);
  });

  it('list responses omit observation history (served by /api/events/{id})', async () => {
    const r = await listEvents(q({ category: 'severeStorms' }));
    expect(r.data.every((e) => e.observations.length === 0)).toBe(true);
  });

  it('paginates with an opaque cursor without overlap', async () => {
    const a = await listEvents(q({ category: 'earthquakes', limit: '50' }));
    const b = await listEvents(q({ category: 'earthquakes', limit: '50', cursor: a.nextCursor! }));
    expect(a.nextCursor).toBeTruthy();
    const ids = new Set(a.data.map((e) => e.id));
    expect(b.data.some((e) => ids.has(e.id))).toBe(false);
  });

  it('empty feed → empty data, not an error', async () => {
    mode.usgs = 'empty';
    const r = await listEvents(q({ category: 'earthquakes' }));
    expect(r.total).toBe(0);
    expect(r.providers[0].ok).toBe(true);
  });

  it('upstream down with no cache → provider marked unavailable, no fabricated data', async () => {
    mode.usgs = 'fail';
    const r = await listEvents(q({ category: 'earthquakes' }));
    expect(r.data).toEqual([]);
    expect(r.providers[0]).toMatchObject({ provider: 'usgs', ok: false, fetchedAt: null });
    expect(r.warnings.some((w) => w.code === 'unavailable')).toBe(true);
  });

  it('malformed payload is rejected by schema validation', async () => {
    mode.usgs = 'malformed';
    const r = await listEvents(q({ category: 'earthquakes' }));
    expect(r.providers[0].ok).toBe(false);
    expect(r.data).toEqual([]);
  });

  it('429 after expiry → last good data served, flagged stale', async () => {
    const first = await listEvents(q({ category: 'earthquakes' }));
    expect(first.stale).toBe(false);
    mode.usgs = '429';
    vi.setSystemTime(Date.now() + 120_000); // past the 60 s TTL
    const r = await listEvents(q({ category: 'earthquakes' }));
    expect(r.total).toBe(first.total);
    expect(r.stale).toBe(true);
    expect(r.providers[0]).toMatchObject({ ok: false, stale: true });
    expect(r.warnings.some((w) => w.code === 'stale')).toBe(true);
  });

  it('serves from cache within TTL (no upstream call)', async () => {
    await listEvents(q({ category: 'earthquakes' }));
    const n = calls.length;
    await listEvents(q({ category: 'earthquakes' }));
    expect(calls.length).toBe(n);
  });
});

describe('shared last-good copy (Workers Cache API)', () => {
  it('a cold isolate whose upstream fails serves the persisted copy, marked stale (QA m1)', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => (mem.has(r.url) ? new Response(mem.get(r.url)) : undefined),
        put: async (r: Request, res: Response) => void mem.set(r.url, await res.text()),
      },
    });
    const ok = await listEvents(q({ category: 'volcanoes' }));
    expect(ok.total).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 0)); // let the background persist finish
    expect([...mem.keys()].some((k) => k.includes('eonet'))).toBe(true);

    __resetCache(); // new isolate: empty memory
    mode.eonet = '429';
    vi.setSystemTime(Date.now() + 20 * 60_000); // persisted copy is older than the 15 min TTL
    const r = await listEvents(q({ category: 'volcanoes' }));
    expect(r.total).toBe(ok.total);
    expect(r.stale).toBe(true);
    expect(r.providers[0]).toMatchObject({ provider: 'eonet', ok: false, stale: true });
  });

  it('a cold isolate uses a fresh persisted copy without calling upstream', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => (mem.has(r.url) ? new Response(mem.get(r.url)) : undefined),
        put: async (r: Request, res: Response) => void mem.set(r.url, await res.text()),
      },
    });
    await listEvents(q({ category: 'earthquakes' }));
    await new Promise((r) => setTimeout(r, 0));
    __resetCache();
    const before = calls.length;
    const r = await listEvents(q({ category: 'earthquakes' }));
    expect(calls.length).toBe(before);
    expect(r.stale).toBe(false);
  });
});
