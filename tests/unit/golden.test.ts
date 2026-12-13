import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CanonicalEvent } from '@terra/contracts';
import { parseUsgs } from '@/lib/server/providers/usgs';
import { parseEonet } from '@/lib/server/providers/eonet';
import { fixture } from './helpers';

/**
 * Cross-language normalisation golden files. The TypeScript normalisers produce them; the .NET adapters
 * (services/tests) must reproduce them field for field. Regenerate with UPDATE_GOLDEN=1 after an intended change.
 */
const DIR = join(__dirname, '..', '..', 'data', 'fixtures', 'golden');
const FETCHED = '2026-12-11T04:15:00Z';

type Geo = CanonicalEvent['geometry'];
function geomSummary(g: Geo) {
  const pts: number[][] = g.type === 'Point' ? [g.coordinates] : g.type === 'LineString' ? g.coordinates : g.coordinates.flat();
  return { type: g.type, n: pts.length, first: pts[0].slice(0, 2), last: pts.at(-1)!.slice(0, 2) };
}
const compact = (e: CanonicalEvent) => ({
  id: e.id, category: e.category, title: e.title, geometry: geomSummary(e.geometry), observedAt: e.observedAt, updatedAt: e.updatedAt,
  validFrom: e.validFrom, validTo: e.validTo, magnitude: e.magnitude, unit: e.unit, depthKm: e.depthKm, sourceUrl: e.sourceUrl,
  quality: e.quality, sourceIds: e.sources.map((s) => s.id), observationCount: e.observations.length,
});

function check(name: string, value: unknown) {
  const file = join(DIR, name);
  if (process.env.UPDATE_GOLDEN === '1' || !existsSync(file)) writeFileSync(file, JSON.stringify(value));
  expect(value).toEqual(JSON.parse(readFileSync(file, 'utf8')));
}

describe('normalisation golden files (shared with the .NET adapters)', () => {
  it('USGS all_day', () => {
    const r = parseUsgs(fixture('usgs', 'all_day.geojson'), FETCHED);
    check('usgs_all_day.json', { excluded: r.excluded, duplicates: r.duplicates, sourceUpdatedAt: r.sourceUpdatedAt, events: r.events.map(compact) });
  });
  it('EONET open', () => {
    const r = parseEonet(fixture('eonet', 'events_open.geojson'), FETCHED);
    check('eonet_open.json', { skipped: r.skipped, invalid: r.invalid, events: r.events.map(compact) });
  });
});
