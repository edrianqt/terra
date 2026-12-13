import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CanonicalEvent, EventsResponse, envelope } from '@terra/contracts';
import { parseUsgs } from '@/lib/server/providers/usgs';
import { parseEonet } from '@/lib/server/providers/eonet';
import { fixture } from './helpers';

/**
 * Phase 7 contract parity: responses recorded by the .NET API tests (services/tests, written to services/artifacts)
 * must satisfy the shared Zod contract and carry exactly what the Next.js normalisers produce for the same fixtures.
 * Locally this skips when the .NET tests have not run; CI sets REQUIRE_DOTNET_ARTIFACTS=1.
 */
const DIR = join(__dirname, '..', '..', 'services', 'artifacts');
const required = process.env.REQUIRE_DOTNET_ARTIFACTS === '1';
const present = existsSync(join(DIR, 'events_usgs.json'));
const read = (f: string) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const strip = (e: Record<string, unknown>) => {
  const { fetchedAt: _f, ...rest } = e;
  return rest;
};

describe.skipIf(!present && !required)('.NET API ↔ shared contract', () => {
  it('artifacts exist', () => expect(present).toBe(true));

  it('list responses satisfy EventsResponse', () => {
    for (const f of ['events_usgs.json', 'events_eonet_region.json', 'events_paged.json']) {
      const r = EventsResponse.safeParse(read(f));
      expect(r.success, `${f}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
    }
  });

  it('detail responses satisfy the event envelope', () => {
    for (const f of ['event_detail_eonet.json', 'event_detail_usgs.json']) {
      const r = envelope(CanonicalEvent).safeParse(read(f));
      expect(r.success, `${f}: ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 3))}`).toBe(true);
    }
  });

  it('layers and analytics use the envelope', () => {
    expect(envelope(z.array(z.object({ id: z.string(), attribution: z.string(), license: z.string(), storage: z.enum(['persisted', 'streamed']) }).loose())).safeParse(read('layers.json')).success).toBe(true);
    expect(envelope(z.object({ rows: z.array(z.object({ bucket: z.string(), category: z.string(), count: z.number().int() })) }).loose()).safeParse(read('analytics.json')).success).toBe(true);
  });

  it('every USGS event equals the TypeScript normaliser output (except fetchedAt)', () => {
    const ts = new Map(parseUsgs(fixture('usgs', 'all_day.geojson'), '2026-12-11T04:15:00Z').events.map((e) => [e.id, e]));
    const net = read('events_usgs.json').data as Array<Record<string, unknown>>;
    expect(net).toHaveLength(ts.size);
    for (const e of net) expect(strip(e), String(e.id)).toEqual(strip(ts.get(String(e.id)) as unknown as Record<string, unknown>));
  });

  it('EONET list items and a detail with observations equal the TypeScript output', () => {
    const ts = new Map(parseEonet(fixture('eonet', 'events_open.geojson'), '2026-12-11T04:15:00Z').events.map((e) => [e.id, e]));
    for (const e of read('events_eonet_region.json').data as Array<Record<string, unknown>>) {
      const want = { ...strip(ts.get(String(e.id)) as unknown as Record<string, unknown>), observations: [] }; // lists are slim
      expect(strip(e), String(e.id)).toEqual(want);
    }
    const d = read('event_detail_eonet.json').data as Record<string, unknown>;
    expect(strip(d)).toEqual(strip(ts.get(String(d.id)) as unknown as Record<string, unknown>));
  });
});
