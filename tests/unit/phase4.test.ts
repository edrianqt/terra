import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { propagate } from 'satellite.js';
import { parseGroup } from '@/lib/server/satellites';
import { epochMs, periodMin, stateAt, toSatrec } from '@/lib/orbits';
import { parseIbtracs, NhcCurrent } from '@/lib/server/cyclones';
import { splitAntimeridian } from '@terra/geo-utils';
import { fixture } from './helpers';

const fx = join(__dirname, '..', '..', 'data', 'fixtures');

describe('SGP4 (satellite.js) vs Vallado reference (python sgp4) — same OMM elements', () => {
  const ref = JSON.parse(readFileSync(join(fx, 'celestrak', '2026-12-11_sgp4_reference.json'), 'utf8'));
  // Pin to the same dated fixtures the reference was generated from (newer files carry newer elements).
  const groups = Object.fromEntries(
    (['stations', 'weather', 'resource'] as const).map((g) => [g, parseGroup(JSON.parse(readFileSync(join(fx, 'celestrak', `2026-12-11_${g}_gp.json`), 'utf8')), g).sats]),
  );
  it.each(ref.sats.map((s: { name: string }) => [s.name, s]))('%s: TEME position within 1 m and velocity within 1 mm/s at 3 epochs', (_n, s) => {
    const sat = groups[s.group].find((x) => x.NORAD_CAT_ID === s.norad)!;
    const rec = toSatrec(sat);
    for (const r of s.results) {
      const pv = propagate(rec, new Date(r.t))!;
      const p = pv.position as { x: number; y: number; z: number };
      const v = pv.velocity as { x: number; y: number; z: number };
      expect(Math.hypot(p.x - r.r[0], p.y - r.r[1], p.z - r.r[2])).toBeLessThan(0.001);
      expect(Math.hypot(v.x - r.v[0], v.y - r.v[1], v.z - r.v[2])).toBeLessThan(1e-6);
    }
  });
  it('ISS geodetic state is physically sensible (altitude, latitude ≤ inclination, speed, period)', () => {
    const iss = groups.stations.find((x) => x.NORAD_CAT_ID === 25544)!;
    const st = stateAt(toSatrec(iss), new Date(epochMs(iss) + 3_600_000))!;
    expect(st.altKm).toBeGreaterThan(380);
    expect(st.altKm).toBeLessThan(450);
    expect(Math.abs(st.lat)).toBeLessThanOrEqual(Number(iss.INCLINATION) + 0.1);
    expect(st.speedKmS).toBeGreaterThan(7.5);
    expect(st.speedKmS).toBeLessThan(7.8);
    expect(periodMin(iss)).toBeGreaterThan(90);
    expect(periodMin(iss)).toBeLessThan(94);
  });
  it('rejects malformed OMM records', () => {
    const r = parseGroup([{ OBJECT_NAME: 'X' }, ...(fixture('celestrak', 'stations_gp.json') as unknown[]).slice(0, 2)], 'stations');
    expect(r.rejected).toBe(1);
    expect(r.sats).toHaveLength(2);
  });
});

describe('IBTrACS ACTIVE parser (fixture 2026-12-12)', () => {
  const csv = readFileSync(join(fx, 'ibtracs', '2026-12-12_ACTIVE.csv'), 'utf8');
  const { storms, rejected } = parseIbtracs(csv);
  it('groups fixes by SID, sorted, units row skipped', () => {
    expect(rejected).toBe(0);
    expect(storms.map((s) => s.name).sort()).toEqual(['BERTRAND', 'XAVIER']);
    expect(storms.reduce((n, s) => n + s.points.length, 0)).toBe(40);
    for (const s of storms) expect(s.points.map((p) => p.t)).toEqual([...s.points.map((p) => p.t)].sort());
  });
  it('keeps the wind source per point (WMO blank in provisional data → USA 1-min)', () => {
    const b = storms.find((s) => s.name === 'BERTRAND')!;
    expect(b.points[0]).toMatchObject({ t: '2026-12-03T06:00:00Z', lat: -5.7, lon: 90.9, windKt: 35, windSource: 'USA (1-min)' });
    expect(b.maxWindKt).toBeGreaterThanOrEqual(35);
  });
  it('normalises 0–360 longitudes and rejects impossible coordinates', () => {
    const lines = csv.split('\n');
    const h = lines[0].split(',');
    const row = lines[2].split(',');
    row[h.indexOf('LON')] = '185.0';
    const bad = [...lines[2].split(',')];
    bad[h.indexOf('LAT')] = '95';
    const r = parseIbtracs([lines[0], lines[1], row.join(','), bad.join(',')].join('\n'));
    expect(r.storms[0].points[0].lon).toBe(-175);
    expect(r.rejected).toBe(1);
  });
});

describe('dateline handling for tracks', () => {
  it('a South Pacific track crossing 180° is split into two lines meeting at ±180', () => {
    const track: [number, number][] = [[176.5, -12], [178.9, -13.1], [-179.2, -14.0], [-177.0, -15.2]];
    const parts = splitAntimeridian(track);
    expect(parts).toHaveLength(2);
    expect(parts[0].at(-1)![0]).toBe(180);
    expect(parts[1][0][0]).toBe(-180);
    const lat = parts[0].at(-1)![1];
    expect(lat).toBeLessThan(-13.1);
    expect(lat).toBeGreaterThan(-14.0);
  });
});

describe('NHC CurrentStorms', () => {
  it('validates the (empty, off-season) fixture', () => {
    expect(NhcCurrent.parse(fixture('nhc', 'CurrentStorms.json')).activeStorms).toEqual([]);
  });
});

describe('CelesTrak failure back-off', () => {
  it('after a failed download, does not contact CelesTrak again for 5 minutes', async () => {
    const { loadGroup } = await import('@/lib/server/satellites');
    const { __resetCache } = await import('@/lib/server/fetcher');
    __resetCache();
    let calls = 0;
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls++;
      return new Response('origin timeout', { status: 522 });
    }) as typeof fetch;
    try {
      await expect(loadGroup('weather')).rejects.toThrow(/522/);
      await expect(loadGroup('weather')).rejects.toThrow(/backing off/);
      expect(calls).toBe(1);
      await expect(loadGroup('weather', Date.now() + 6 * 60_000)).rejects.toThrow(/522/);
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
