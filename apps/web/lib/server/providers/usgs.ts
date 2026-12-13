import { type CanonicalEvent, UsgsCollection, type UsgsFeature } from '@terra/contracts';

/** USGS summary feeds. Window → feed (USGS publishes fixed windows; we filter by time afterwards). */
export const USGS_FEEDS = {
  day: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson',
  week: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_week.geojson',
  month: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson',
} as const;
export type UsgsWindow = keyof typeof USGS_FEEDS;
/** The 30-day feed is M2.5+ only (size); the UI states this. */
export const USGS_FEED_MIN_MAG: Record<UsgsWindow, number | null> = { day: null, week: null, month: 2.5 };

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export function normalizeUsgsFeature(f: UsgsFeature, fetchedAt: string): CanonicalEvent {
  const [lon, lat, depth] = f.geometry.coordinates;
  const p = f.properties;
  return {
    id: `usgs:${f.id}`,
    provider: 'usgs',
    providerId: f.id,
    category: 'earthquakes',
    title: p.title,
    geometry: { type: 'Point', coordinates: [lon, lat] },
    observedAt: iso(p.time),
    updatedAt: p.updated == null ? null : iso(p.updated),
    fetchedAt,
    validFrom: null,
    validTo: null,
    magnitude: p.mag,
    unit: p.magType,
    depthKm: depth,
    sourceUrl: p.url,
    quality: p.status,
    sources: [{ id: 'USGS', label: 'USGS event page', url: p.url }],
    observations: [],
    rawMetadata: {
      place: p.place,
      type: p.type,
      net: p.net,
      code: p.code,
      ids: p.ids,
      sig: p.sig,
      tsunami: p.tsunami,
      alert: p.alert,
      felt: p.felt,
      mmi: p.mmi,
      detail: p.detail ?? null,
      payloadRef: `usgs:feature:${f.id}`,
    },
  };
}

export function parseUsgs(json: unknown, fetchedAt: string) {
  const col = UsgsCollection.parse(json);
  // Only seismic "earthquake" type is shown in the earthquakes layer; quarry blasts etc. are kept out but counted.
  // Revisions: if an id appears more than once, the most recently updated record wins.
  const latest = new Map<string, UsgsFeature>();
  for (const f of col.features) {
    const prev = latest.get(f.id);
    if (!prev || (f.properties.updated ?? 0) >= (prev.properties.updated ?? 0)) latest.set(f.id, f);
  }
  const unique = [...latest.values()];
  const quakes = unique.filter((f) => f.properties.type === 'earthquake');
  // Impossible coordinates (e.g. latitude/longitude swapped) are rejected and reported, never corrected (D-012).
  const valid = (f: UsgsFeature) => {
    const [lon, lat] = f.geometry.coordinates;
    return Number.isFinite(lon) && Number.isFinite(lat) && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90;
  };
  const invalid = quakes.filter((f) => !valid(f)).map((f) => f.id);
  const events = quakes.filter(valid).map((f) => normalizeUsgsFeature(f, fetchedAt));
  return {
    events,
    invalid,
    excluded: unique.length - quakes.length,
    duplicates: col.features.length - unique.length,
    sourceUpdatedAt: iso(col.metadata.generated),
  };
}
