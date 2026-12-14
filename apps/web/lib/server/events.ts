import type { CanonicalEvent, EventsQuery, ProviderStatus, Warning } from '@terra/contracts';
import { inBBox } from '@terra/geo-utils';
import { cached, fetchUpstream } from './fetcher';
import { EONET_OPEN_URL, parseEonet } from './providers/eonet';
import { parseUsgs, USGS_FEEDS, USGS_FEED_MIN_MAG, type UsgsWindow } from './providers/usgs';

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const DAY = 86_400_000;

export const TTL = { usgs: 60_000, eonet: 15 * 60_000 } as const;

export function usgsWindowFor(fromIso: string | undefined, now = Date.now()): UsgsWindow {
  if (!fromIso) return 'week';
  const age = now - Date.parse(fromIso);
  if (age <= DAY + 60_000) return 'day';
  if (age <= 7 * DAY + 60_000) return 'week';
  return 'month';
}

export async function loadUsgs(window: UsgsWindow) {
  return cached(`usgs:${window}`, TTL.usgs, async () => {
    const res = await fetchUpstream(USGS_FEEDS[window]);
    const parsed = parseUsgs(await res.json(), nowIso());
    return { value: parsed, sourceUpdatedAt: parsed.sourceUpdatedAt };
  }, { persist: true });
}

export async function loadEonet() {
  return cached('eonet:open', TTL.eonet, async () => {
    const res = await fetchUpstream(EONET_OPEN_URL, { timeoutMs: 30_000 });
    const parsed = parseEonet(await res.json(), nowIso());
    // EONET has no feed-level timestamp; newest observation is the best available proxy.
    const newest = parsed.events.reduce((m, e) => (e.observedAt > m ? e.observedAt : m), '');
    return { value: parsed, sourceUpdatedAt: newest || null };
  }, { persist: true });
}

function status(provider: ProviderStatus['provider'], r: PromiseSettledResult<{ fetchedAt: number; sourceUpdatedAt: string | null; stale: boolean; error: string | null }>, count: number): ProviderStatus {
  if (r.status === 'rejected')
    return { provider, ok: false, count: 0, fetchedAt: null, sourceUpdatedAt: null, stale: true, error: String((r.reason as Error)?.message ?? r.reason) };
  const v = r.value;
  return { provider, ok: !v.error, count, fetchedAt: new Date(v.fetchedAt).toISOString().replace(/\.\d{3}Z$/, 'Z'), sourceUpdatedAt: v.sourceUpdatedAt, stale: v.stale, error: v.error };
}

/** Strip heavy per-event history from list responses (served by /api/events/{id}). */
const slim = (e: CanonicalEvent): CanonicalEvent => (e.observations.length ? { ...e, observations: [] } : e);

export async function listEvents(q: EventsQuery) {
  const wantQuakes = !q.category || q.category.includes('earthquakes');
  const wantEonet = !q.category || q.category.some((c) => c !== 'earthquakes');
  const window = usgsWindowFor(q.from);
  const [u, e] = await Promise.allSettled([
    wantQuakes ? loadUsgs(window) : Promise.reject(new Error('not requested')),
    wantEonet ? loadEonet() : Promise.reject(new Error('not requested')),
  ]);
  const warnings: Warning[] = [];
  const providers: ProviderStatus[] = [];
  let all: CanonicalEvent[] = [];
  if (wantQuakes) {
    const evs = u.status === 'fulfilled' ? u.value.value.events : [];
    all = all.concat(evs);
    providers.push(status('usgs', u, evs.length));
    const min = USGS_FEED_MIN_MAG[window];
    if (min != null) warnings.push({ provider: 'usgs', code: 'feed-min-magnitude', message: `Windows longer than 7 days use the USGS M${min}+ 30-day feed.` });
    if (u.status === 'fulfilled' && u.value.value.excluded) warnings.push({ provider: 'usgs', code: 'non-earthquake-excluded', message: `${u.value.value.excluded} non-earthquake seismic events (e.g. quarry blasts) excluded.` });
    const badQuakes = u.status === 'fulfilled' ? (u.value.value.invalid ?? []) : []; // ?? []: copies cached before Phase 8
    if (badQuakes.length) warnings.push({ provider: 'usgs', code: 'invalid-coordinates', message: `${badQuakes.length} USGS record(s) with out-of-range coordinates were not plotted (${badQuakes.slice(0, 3).join(', ')}${badQuakes.length > 3 ? '…' : ''}).` });
  }
  if (wantEonet) {
    const evs = e.status === 'fulfilled' ? e.value.value.events : [];
    all = all.concat(evs);
    providers.push(status('eonet', e, evs.length));
    const bad = e.status === 'fulfilled' ? e.value.value.invalid : [];
    if (bad.length) warnings.push({ provider: 'eonet', code: 'invalid-coordinates', message: `${bad.length} EONET record(s) with out-of-range coordinates were not plotted (${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}).` });
  }
  for (const p of providers) {
    if (!p.ok) warnings.push({ provider: p.provider, code: p.stale && p.fetchedAt ? 'stale' : 'unavailable', message: p.error ?? 'unavailable' });
  }

  const fromT = q.from ? Date.parse(q.from) : -Infinity;
  const toT = q.to ? Date.parse(q.to) : Infinity;
  const filtered = all.filter((ev) => {
    if (q.category && !q.category.includes(ev.category)) return false;
    if (ev.provider === 'eonet') {
      // EONET events are intervals: active from first observation until closed (validTo) or still open.
      const a = Date.parse(ev.validFrom ?? ev.observedAt);
      const b = ev.validTo ? Date.parse(ev.validTo) : Infinity;
      if (a > toT || b < fromT) return false;
    } else {
      const t = Date.parse(ev.observedAt);
      if (t < fromT || t > toT) return false;
    }
    // minMagnitude applies to earthquake magnitudes only (EONET units are acres, kts, NM² — not comparable).
    if (q.minMagnitude != null && ev.category === 'earthquakes' && (ev.magnitude == null || ev.magnitude < q.minMagnitude)) return false;
    if (q.bbox) {
      const c = ev.geometry.type === 'Point' ? ev.geometry.coordinates : ev.geometry.type === 'LineString' ? ev.geometry.coordinates.at(-1)! : ev.geometry.coordinates[0][0];
      if (!inBBox(c as [number, number], q.bbox)) return false;
    }
    return true;
  });
  filtered.sort((a, b) => (a.observedAt < b.observedAt ? 1 : a.observedAt > b.observedAt ? -1 : a.id.localeCompare(b.id)));

  const offset = q.cursor ? Number.parseInt(Buffer.from(q.cursor, 'base64url').toString(), 10) || 0 : 0;
  const page = filtered.slice(offset, offset + q.limit).map(slim);
  const next = offset + q.limit < filtered.length ? Buffer.from(String(offset + q.limit)).toString('base64url') : null;
  const okProviders = providers.filter((p) => p.sourceUpdatedAt);
  return {
    data: page,
    fetchedAt: nowIso(),
    sourceUpdatedAt: okProviders.length ? okProviders.map((p) => p.sourceUpdatedAt!).sort()[0] : null,
    stale: providers.some((p) => p.stale),
    nextCursor: next,
    warnings,
    providers,
    total: filtered.length,
  };
}

export async function getEvent(id: string) {
  const [provider, ...rest] = id.split(':');
  const providerId = rest.join(':');
  if (!providerId) return null;
  if (provider === 'eonet') {
    const r = await loadEonet();
    const data = r.value.events.find((e) => e.providerId === providerId);
    if (!data && r.stale) throw new Error('EONET unavailable');
    return data ? { data, stale: r.stale, fetchedAt: r.fetchedAt } : null;
  }
  if (provider === 'usgs') {
    if (!/^[a-z0-9]{2,30}$/i.test(providerId)) return null;
    let incomplete = false;
    for (const w of ['day', 'week', 'month'] as const) {
      const r = await loadUsgs(w).catch(() => null);
      const hit = r?.value.events.find((e) => e.providerId === providerId);
      if (hit && r) return { data: hit, stale: r.stale, fetchedAt: r.fetchedAt };
      if (!r || r.stale) incomplete = true;
    }
    if (incomplete) throw new Error('USGS lookup incomplete');
    return null;
  }
  return null;
}
