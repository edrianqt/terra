import { afterEach, describe, expect, it, vi } from 'vitest';
import { CanonicalEvent, EventsQuery, Geometry, Position } from '@terra/contracts';
import { anchorOf, distanceKm, inBBox, inPolygon, splitAntimeridian, wrapLon } from '@terra/geo-utils';
import { fetchUpstream, UpstreamError } from '@/lib/server/fetcher';
import { parseUsgs } from '@/lib/server/providers/usgs';
import { parseEonet } from '@/lib/server/providers/eonet';

// Phase 8 QA: reliability of the upstream fetcher and the geospatial rules (guide §12 "Geospatial").

afterEach(() => vi.unstubAllGlobals());

describe('reliability: upstream fetcher', () => {
  it('refuses hosts outside the allowlist, plain http and embedded credentials without any network call', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    await expect(fetchUpstream('https://evil.example/x.json')).rejects.toThrow(/not allowlisted/);
    await expect(fetchUpstream('http://earthquake.usgs.gov/x.json')).rejects.toThrow(/only https/);
    await expect(fetchUpstream('https://user:pw@earthquake.usgs.gov/x.json')).rejects.toThrow(/credentials/);
    expect(f).not.toHaveBeenCalled();
  });

  it('times out a hanging upstream and retries a bounded number of times', async () => {
    const f = vi.fn((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))));
    vi.stubGlobal('fetch', f);
    const t0 = Date.now();
    await expect(fetchUpstream('https://earthquake.usgs.gov/x.json', { timeoutMs: 60, retries: 1 })).rejects.toBeInstanceOf(Error);
    expect(f).toHaveBeenCalledTimes(2);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('retries 429 and 5xx, but not other 4xx', async () => {
    const seq = [429, 503, 200];
    const f = vi.fn(async () => new Response('{}', { status: seq.shift() ?? 200 }));
    vi.stubGlobal('fetch', f);
    const ok = await fetchUpstream('https://earthquake.usgs.gov/x.json', { retries: 2 });
    expect(ok.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(3);

    const g = vi.fn(async () => new Response('nope', { status: 404 }));
    vi.stubGlobal('fetch', g);
    const err = await fetchUpstream('https://earthquake.usgs.gov/x.json', { retries: 2 }).catch((e) => e);
    expect(err).toBeInstanceOf(UpstreamError);
    expect((err as UpstreamError).status).toBe(404);
    expect(g).toHaveBeenCalledTimes(1);
  });
});

const usgs = (coords: number[], extra: Record<string, unknown> = {}) => ({
  type: 'FeatureCollection',
  metadata: { generated: 1765426500000, count: 1, title: 't', url: 'https://earthquake.usgs.gov/x', status: 200 },
  features: [{ type: 'Feature', id: 'q1', geometry: { type: 'Point', coordinates: coords }, properties: {
    time: 1765426500123, updated: 1765426600000, url: 'https://earthquake.usgs.gov/q1', type: 'earthquake', title: 'M 5.0 - test', mag: 5, magType: 'mww',
    status: 'reviewed', place: 'test', tsunami: 0, sig: 400, net: 'us', code: 'q1', ids: ',usq1,', alert: null, felt: null, mmi: null, ...extra } }],
});

describe('geospatial: coordinates, poles, dateline', () => {
  it('positions are [longitude, latitude]; ±180 and ±90 are valid, beyond is rejected', () => {
    expect(Position.safeParse([180, 90]).success).toBe(true);
    expect(Position.safeParse([-180, -90]).success).toBe(true);
    expect(Position.safeParse([180.0001, 0]).success).toBe(false);
    expect(Position.safeParse([0, 90.0001]).success).toBe(false);
    // Manila written lat,lon by mistake gives latitude 120.98: impossible, so it is rejected, never swapped back.
    expect(Position.safeParse([120.98, 14.6]).success).toBe(true);
    expect(Position.safeParse([14.6, 120.98]).success).toBe(false);
    const swapped = parseUsgs(usgs([14.6, 120.98, 10]), '2026-12-11T04:15:00Z');
    expect(swapped.events).toHaveLength(0);
  });

  it('the USGS normaliser keeps lon,lat order and depth in km, unconverted', () => {
    const [e] = parseUsgs(usgs([120.98, 14.6, 33.5]), '2026-12-11T04:15:00Z').events;
    expect(e.geometry).toEqual({ type: 'Point', coordinates: [120.98, 14.6] });
    expect(e.depthKm).toBe(33.5);
    expect(e.unit).toBe('mww');
    expect(inPolygon(e.geometry.coordinates as [number, number], [[115, 5], [115, 15], [120, 21], [120, 25], [135, 25], [135, 5], [115, 5]])).toBe(true);
  });

  it('poles: events at ±90° are accepted and distances are exact', () => {
    const [n] = parseUsgs(usgs([0, 90, 0]), '2026-12-11T04:15:00Z').events;
    expect(n.geometry.coordinates).toEqual([0, 90]);
    expect(distanceKm([0, 90], [0, -90])).toBeCloseTo(Math.PI * 6371.0088, 3);
    expect(distanceKm([0, 90], [137, 90])).toBeCloseTo(0, 9); // every longitude is the same point at a pole
    expect(inBBox([45, 90], [-180, 80, 180, 90])).toBe(true);
  });

  it('dateline: longitudes wrap, boxes and tracks crossing 180° behave', () => {
    expect(wrapLon(181)).toBeCloseTo(-179);
    expect(wrapLon(-181)).toBeCloseTo(179);
    expect(wrapLon(540)).toBeCloseTo(180);
    expect(inBBox([179.5, 0], [170, -10, -170, 10])).toBe(true);
    expect(inBBox([-179.5, 0], [170, -10, -170, 10])).toBe(true);
    expect(inBBox([0, 0], [170, -10, -170, 10])).toBe(false);
    const parts = splitAntimeridian([[178, 10], [-178, 12]]);
    expect(parts).toHaveLength(2);
    expect(parts[0].at(-1)![0]).toBe(180);
    expect(parts[1][0][0]).toBe(-180);
    expect(parts[0].at(-1)![1]).toBeCloseTo(11);
    expect(distanceKm([179.9, 0], [-179.9, 0])).toBeLessThan(23); // short way across the dateline, not 40,000 km
  });

  it('geometry types: Point, LineString and Polygon only; tracks anchor at the latest fix', () => {
    expect(Geometry.safeParse({ type: 'Point', coordinates: [1, 2] }).success).toBe(true);
    expect(Geometry.safeParse({ type: 'LineString', coordinates: [[1, 2], [3, 4]] }).success).toBe(true);
    expect(Geometry.safeParse({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }).success).toBe(true);
    expect(Geometry.safeParse({ type: 'MultiPolygon', coordinates: [] }).success).toBe(false);
    expect(Geometry.safeParse({ type: 'Point', coordinates: [1] }).success).toBe(false);
    expect(anchorOf({ type: 'LineString', coordinates: [[140, 15], [133, 16]] })).toEqual([133, 16]);
  });
});

describe('geospatial: time and units', () => {
  it('normalised timestamps are UTC with Z and whole seconds; offsets are rejected at the API boundary', () => {
    const [e] = parseUsgs(usgs([120, 14, 5]), '2026-12-11T04:15:00Z').events;
    expect(e.observedAt).toBe('2025-12-11T04:15:00Z');
    expect(CanonicalEvent.shape.observedAt.safeParse('2026-12-11T12:15:00+08:00').success).toBe(false);
    expect(EventsQuery.safeParse({ from: '2026-12-11T12:15:00+08:00' }).success).toBe(false);
    expect(EventsQuery.safeParse({ from: '2026-12-11T04:15:00Z' }).success).toBe(true);
  });

  it('EONET keeps the provider magnitude unit (no conversion) and the latest observation', () => {
    const fc = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [130, 15] }, properties: { id: 'E1', title: 'Typhoon X', description: null, link: 'https://eonet.gsfc.nasa.gov/api/v3/events/E1', closed: null, categories: [{ id: 'severeStorms', title: 'Severe Storms' }], date: '2026-12-01T00:00:00Z', magnitudeValue: 65, magnitudeUnit: 'kts', sources: [] } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [128, 16] }, properties: { id: 'E1', title: 'Typhoon X', description: null, link: 'https://eonet.gsfc.nasa.gov/api/v3/events/E1', closed: null, categories: [{ id: 'severeStorms', title: 'Severe Storms' }], date: '2026-12-01T06:00:00Z', magnitudeValue: 90, magnitudeUnit: 'kts', sources: [] } },
      ],
    };
    const [e] = parseEonet(fc, '2026-12-11T04:15:00Z').events;
    expect([e.magnitude, e.unit]).toEqual([90, 'kts']);
    expect(e.geometry.coordinates).toEqual([128, 16]);
    expect(e.observations.map((o) => o.at)).toEqual(['2026-12-01T00:00:00Z', '2026-12-01T06:00:00Z']);
  });
});
