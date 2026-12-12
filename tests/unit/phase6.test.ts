import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inPolygon } from '@terra/geo-utils';
import { PH, eventInRegion, fmtRegionTime } from '../../apps/web/lib/regions';
import { climatology, olsSlope, regionalAnomaly, type PointSeries } from '../../apps/web/lib/climateStats';
import { toCsv } from '../../apps/web/lib/csv';

const ROOT = join(__dirname, '..', '..');
const loadSet = (name: string): PointSeries[] =>
  readdirSync(join(ROOT, 'data/climate/points', name)).map((f) => JSON.parse(readFileSync(join(ROOT, 'data/climate/points', name, f), 'utf8')));
const product = JSON.parse(readFileSync(join(ROOT, 'apps/web/public/data/climate/ph.json'), 'utf8'));

describe('Philippine Area of Responsibility', () => {
  it('matches the PAGASA vertices and handles inside, outside and boundary points', () => {
    expect(PH.ring.slice(0, -1)).toEqual([[115, 5], [115, 15], [120, 21], [120, 25], [135, 25], [135, 5]]);
    expect(inPolygon([121.0, 14.6], PH.ring)).toBe(true); // Manila
    expect(inPolygon([125.6, 7.1], PH.ring)).toBe(true); // Davao
    expect(inPolygon([121.5, 25.0], PH.ring)).toBe(true); // on the northern edge (boundary counts as inside)
    expect(inPolygon([135, 10], PH.ring)).toBe(true); // on the eastern edge
    expect(inPolygon([116, 19], PH.ring)).toBe(false); // west of the 15N115E–21N120E diagonal (South China Sea)
    expect(inPolygon([117.5, 18.1], PH.ring)).toBe(false); // just north-west of the diagonal (it crosses 117.5°E at 18°N)
    expect(inPolygon([117.5, 17.9], PH.ring)).toBe(true); // just inside it
    expect(inPolygon([117.5, 18], PH.ring)).toBe(true); // on it
    expect(inPolygon([121.5, 25.3], PH.ring)).toBe(false); // Taiwan north of 25N
    expect(inPolygon([140, 10], PH.ring)).toBe(false);
    expect(inPolygon([103.8, 1.35], PH.ring)).toBe(false); // Singapore
  });
  it('filters events by their anchor (latest fix for tracks)', () => {
    const pt = (lon: number, lat: number) => ({ geometry: { type: 'Point', coordinates: [lon, lat] } }) as never;
    expect(eventInRegion(PH, pt(122, 12))).toBe(true);
    expect(eventInRegion(PH, pt(110, 12))).toBe(false);
    const track = { geometry: { type: 'LineString', coordinates: [[140, 15], [133, 16]] } } as never; // entering the PAR
    expect(eventInRegion(PH, track)).toBe(true);
  });
  it('formats Philippine Standard Time (UTC+8, no DST)', () => {
    expect(fmtRegionTime('2026-12-12T08:34:00Z')).toBe('12 Dec 2026, 16:34 PhST');
    expect(fmtRegionTime('2026-06-30T20:05:00Z', PH, false)).toBe('04:05 PhST');
  });
});

describe('CSV export', () => {
  it('quotes separators and neutralises formula injection', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['=HYPERLINK("x")', null], [-1.5, 'ok']])).toBe('a,b\r\n"x,y","say ""hi"""\r\n"\'=HYPERLINK(""x"")",\r\n-1.5,ok\r\n');
  });
});

describe('ERA5 anomalies: independent recompute of the published Philippine product', () => {
  const grid = loadSet('ph-grid');
  it('uses the full 35-point grid over the documented period with no missing months', () => {
    expect(grid).toHaveLength(35);
    expect(product.meta.samplePoints).toBe(35);
    expect(product.meta.baseline).toBe('1991–2020');
    expect(product.region.monthly.every((r: { tWeight: number }) => r.tWeight === 1)).toBe(true);
  });
  it('baseline anomalies average to ~0 for every calendar month (consistent climatology)', () => {
    for (let m = 1; m <= 12; m++) {
      const rows = product.region.monthly.filter((r: { ym: string }) => Number(r.ym.slice(0, 4)) <= 2020 && Number(r.ym.slice(5)) === m);
      const mean = rows.reduce((a: number, r: { tAnom: number }) => a + r.tAnom, 0) / rows.length;
      expect(rows).toHaveLength(30);
      expect(Math.abs(mean)).toBeLessThan(0.001);
    }
  });
  it('recomputes every regional monthly temperature anomaly within rounding', () => {
    let worst = 0;
    for (const r of product.region.monthly as Array<{ ym: string; tAnom: number }>) {
      const mine = regionalAnomaly(grid, 'temperature_2m_mean', r.ym)!;
      worst = Math.max(worst, Math.abs(mine - r.tAnom));
    }
    expect(worst).toBeLessThan(0.0006);
  });
  it('recomputes annual means and the trend', () => {
    const years = product.region.annual as Array<{ year: number; tAnom: number }>;
    const mine = years.map((y) => {
      const ms = Array.from({ length: 12 }, (_, i) => regionalAnomaly(grid, 'temperature_2m_mean', `${y.year}-${String(i + 1).padStart(2, '0')}`)!);
      return ms.reduce((a, b) => a + b, 0) / 12;
    });
    years.forEach((y, i) => expect(Math.abs(mine[i] - y.tAnom)).toBeLessThan(0.0006));
    const slope = olsSlope(years.map((y) => y.year), mine) * 10;
    expect(Math.abs(slope - product.region.trend.perDecadeC)).toBeLessThan(0.0006);
    expect(product.region.lastFullYear).toBe(2025);
  });
  it('recomputes regional precipitation anomalies (mm)', () => {
    for (const r of (product.region.monthly as Array<{ ym: string; pAnom: number }>).filter((_, i) => i % 7 === 0)) {
      expect(Math.abs(regionalAnomaly(grid, 'precipitation_sum', r.ym)! - r.pAnom)).toBeLessThan(0.006);
    }
  });
  it('marks a region month missing when too little of the area has data (no infill)', () => {
    const holed = grid.map((p, i) => (i < 5 ? { ...p, monthly: { ...p.monthly, temperature_2m_mean: { ...p.monthly.temperature_2m_mean, '2024-04': null } } } : p));
    expect(regionalAnomaly(holed, 'temperature_2m_mean', '2024-04')).toBeNull(); // 5 of 35 cells ≈ 14 % of the weight gone
    const one = grid.map((p, i) => (i === 0 ? { ...p, monthly: { ...p.monthly, temperature_2m_mean: { ...p.monthly.temperature_2m_mean, '2024-04': null } } } : p));
    expect(regionalAnomaly(one, 'temperature_2m_mean', '2024-04')).not.toBeNull();
  });
  it('drops a point climatology with fewer than 25 baseline years', () => {
    const s: Record<string, number | null> = {};
    for (let y = 1991; y <= 2020; y++) s[`${y}-01`] = y <= 2014 ? 10 : null; // 24 years
    expect(climatology(s)[0]).toBeNull();
    s['2015-01'] = 10;
    expect(climatology(s)[0]).toBe(10);
  });
  it('city summaries use their own ERA5 cell climatology', () => {
    const cities = loadSet('ph-cities');
    for (const c of product.cities as Array<{ id: string; latest: { ym: string; tAnom: number } }>) {
      const p = cities.find((x) => x.id === c.id)!;
      const clim = climatology(p.monthly.temperature_2m_mean)[Number(c.latest.ym.slice(5)) - 1]!;
      expect(Math.abs(p.monthly.temperature_2m_mean[c.latest.ym]! - clim - c.latest.tAnom)).toBeLessThan(0.0006);
    }
  });
});
