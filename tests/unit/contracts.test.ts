import { describe, expect, it } from 'vitest';
import { CanonicalEvent, EonetCollection, EventsQuery, UsgsCollection } from '@terra/contracts';
import { parseUsgs } from '@/lib/server/providers/usgs';
import { parseEonet } from '@/lib/server/providers/eonet';
import { fixture } from './helpers';

const NOW = '2026-12-11T04:30:00Z';

describe('provider payloads validate against schemas (dated fixtures)', () => {
  it('USGS all_day', () => expect(UsgsCollection.safeParse(fixture('usgs', 'all_day.geojson')).success).toBe(true));
  it('USGS 2.5_week', () => expect(UsgsCollection.safeParse(fixture('usgs', '2.5_week.geojson')).success).toBe(true));
  it('EONET open events', () => expect(EonetCollection.safeParse(fixture('eonet', 'events_open.geojson')).success).toBe(true));
});

describe('USGS normalisation', () => {
  const raw = fixture('usgs', 'all_day.geojson') as { features: Array<{ id: string; properties: Record<string, unknown>; geometry: { coordinates: number[] } }> };
  const { events } = parseUsgs(raw, NOW);
  it('every event satisfies the canonical contract', () => {
    for (const e of events) expect(CanonicalEvent.safeParse(e).success).toBe(true);
  });
  it('keeps lon, lat order and depth km from coordinates[2]', () => {
    const f = raw.features.find((x) => x.properties.type === 'earthquake')!;
    const e = events.find((x) => x.providerId === f.id)!;
    expect(e.geometry).toEqual({ type: 'Point', coordinates: [f.geometry.coordinates[0], f.geometry.coordinates[1]] });
    expect(e.depthKm).toBe(f.geometry.coordinates[2]);
  });
  it('uses UTC ISO timestamps from epoch ms and preserves magType as unit', () => {
    const f = raw.features[0];
    const e = events.find((x) => x.providerId === f.id)!;
    expect(e.observedAt).toBe(new Date(f.properties.time as number).toISOString().replace(/\.\d{3}Z$/, 'Z'));
    expect(e.unit).toBe(f.properties.magType);
  });
  it('null upstream values stay null', () => {
    const copy = structuredClone(raw);
    copy.features[0].properties.mag = null;
    copy.features[0].properties.type = 'earthquake';
    const e = parseUsgs(copy, NOW).events.find((x) => x.providerId === copy.features[0].id)!;
    expect(e.magnitude).toBeNull();
  });
  it('replaces revised events: duplicate id keeps the latest update', () => {
    const copy = structuredClone(raw);
    const f = copy.features.find((x) => x.properties.type === 'earthquake')!;
    const revised = structuredClone(f);
    revised.properties.updated = (f.properties.updated as number) + 60_000;
    revised.properties.mag = 9.9;
    copy.features.unshift(revised);
    const r = parseUsgs(copy, NOW);
    const hits = r.events.filter((e) => e.providerId === f.id);
    expect(hits).toHaveLength(1);
    expect(hits[0].magnitude).toBe(9.9);
    expect(r.duplicates).toBe(1);
  });
  it('excludes non-earthquake seismic types from the earthquake layer', () => {
    const nonEq = raw.features.filter((f) => f.properties.type !== 'earthquake').length;
    expect(parseUsgs(raw, NOW).excluded).toBe(nonEq);
  });
});

describe('EONET grouping', () => {
  const raw = fixture('eonet', 'events_open.geojson') as { features: Array<{ properties: { id: string; date?: string } ; geometry: { type: string } }> };
  const { events, skipped } = parseEonet(raw, NOW);
  const ids = new Set(raw.features.map((f) => f.properties.id));
  it('one canonical event per EONET id', () => {
    expect(events.length + skipped).toBe(ids.size);
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });
  it('every event satisfies the canonical contract', () => {
    const bad = events.filter((e) => !CanonicalEvent.safeParse(e).success);
    expect(bad.map((b) => b.id)).toEqual([]);
  });
  it('keeps full geometry history, sorted, latest observation drives geometry/time', () => {
    const multi = events.filter((e) => e.observations.length > 1);
    expect(multi.length).toBeGreaterThan(0);
    for (const e of multi) {
      const at = e.observations.map((o) => o.at);
      expect([...at].sort()).toEqual(at);
      expect(e.observedAt).toBe(at[at.length - 1]);
      expect(e.validFrom).toBe(at[0]);
      expect(e.geometry).toEqual(e.observations[e.observations.length - 1].geometry);
    }
    const counts = new Map<string, number>();
    for (const f of raw.features) counts.set(f.properties.id, (counts.get(f.properties.id) ?? 0) + 1);
    for (const e of events.slice(0, 200)) expect(e.observations.length).toBe(counts.get(e.providerId));
  });
  it('handles LineString icebergs that carry geometryDates instead of date', () => {
    const lineIds = new Set(raw.features.filter((f) => f.geometry.type === 'LineString').map((f) => f.properties.id));
    expect(lineIds.size).toBeGreaterThan(0);
    const lines = events.filter((e) => lineIds.has(e.providerId));
    expect(lines.length).toBe(lineIds.size);
  });
  it('preserves source units verbatim (no conversion)', () => {
    const units = new Set(events.map((e) => e.unit).filter(Boolean));
    for (const u of units) expect(['acres', 'NM^2', 'kts']).toContain(u);
  });
});

describe('EventsQuery validation', () => {
  it('accepts a valid query', () => {
    const q = EventsQuery.parse({ bbox: '116,4,127,21', category: 'earthquakes,volcanoes', minMagnitude: '4.5', limit: '100' });
    expect(q.bbox).toEqual([116, 4, 127, 21]);
    expect(q.category).toEqual(['earthquakes', 'volcanoes']);
    expect(q.minMagnitude).toBe(4.5);
  });
  it.each([{ bbox: '999' }, { bbox: '0,95,1,96' }, { category: 'aliens' }, { limit: '0' }, { limit: '99999' }, { from: 'yesterday' }])('rejects %o', (bad) => {
    expect(EventsQuery.safeParse(bad).success).toBe(false);
  });
});

describe('invalid upstream coordinates', () => {
  it('rejects out-of-range EONET positions instead of correcting them (fixture 2026-12-11 has two: [189,7] and [14,200])', () => {
    const { events, invalid } = parseEonet(fixture('eonet', 'events_open.geojson'), NOW);
    expect(invalid).toEqual(expect.arrayContaining(['EONET_20386', 'EONET_20156']));
    for (const id of invalid) {
      const e = events.find((x) => x.providerId === id);
      if (e) for (const o of e.observations) expect(Math.abs((o.geometry.coordinates as number[])[1] ?? 0)).toBeLessThanOrEqual(90);
    }
  });
});
