import { Category, type CanonicalEvent, EonetCollection, type EonetFeature, type Observation, type SourceLink } from '@terra/contracts';

export const EONET_OPEN_URL = 'https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open';

const toIso = (s: string) => new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z').toISOString().replace(/\.\d{3}Z$/, 'Z');

function featureDate(f: EonetFeature): string | null {
  if (f.properties.date) return toIso(f.properties.date);
  const g = f.properties.geometryDates;
  return g?.length ? toIso(g[g.length - 1]) : null;
}

function safeUrl(u: string): string | null {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x.toString() : null;
  } catch {
    return null;
  }
}

/**
 * EONET's GeoJSON feed emits one Feature per geometry observation.
 * Group by event id, sort observations by time, latest observation = event geometry.
 */
const validPos = (c: number[]) => c[0] >= -180 && c[0] <= 180 && c[1] >= -90 && c[1] <= 90;
function validGeometry(g: EonetFeature['geometry']): boolean {
  if (g.type === 'Point') return validPos(g.coordinates);
  if (g.type === 'LineString') return g.coordinates.length >= 2 && g.coordinates.every(validPos);
  return g.coordinates.every((r) => r.every(validPos));
}

export function groupEonet(features: EonetFeature[], fetchedAt: string): { events: CanonicalEvent[]; skipped: number; invalid: string[] } {
  const groups = new Map<string, EonetFeature[]>();
  for (const f of features) {
    const arr = groups.get(f.properties.id);
    if (arr) arr.push(f);
    else groups.set(f.properties.id, [f]);
  }
  const events: CanonicalEvent[] = [];
  let skipped = 0;
  const invalid: string[] = [];
  for (const [id, fs] of groups) {
    const obs: Observation[] = [];
    for (const f of fs) {
      const at = featureDate(f);
      if (!at) continue;
      // Out-of-range coordinates are upstream errors: rejected, reported, never "corrected".
      if (!validGeometry(f.geometry)) {
        invalid.push(id);
        continue;
      }
      obs.push({ at, geometry: f.geometry as Observation['geometry'], magnitude: f.properties.magnitudeValue ?? null, unit: f.properties.magnitudeUnit ?? null });
    }
    const catId = fs[0].properties.categories[0].id;
    const cat = Category.safeParse(catId);
    if (!obs.length || !cat.success) {
      skipped++;
      continue;
    }
    obs.sort((a, b) => a.at.localeCompare(b.at));
    const last = obs[obs.length - 1];
    const p = fs[0].properties;
    const srcMap = new Map<string, SourceLink>();
    for (const f of fs)
      for (const s of f.properties.sources ?? []) {
        const url = safeUrl(s.url);
        if (url && !srcMap.has(s.id)) srcMap.set(s.id, { id: s.id, label: s.id, url });
      }
    const eventPage = `https://eonet.gsfc.nasa.gov/api/v3/events/${encodeURIComponent(id)}`;
    events.push({
      id: `eonet:${id}`,
      provider: 'eonet',
      providerId: id,
      category: cat.data,
      title: p.title,
      geometry: last.geometry,
      observedAt: last.at,
      updatedAt: null,
      fetchedAt,
      validFrom: obs[0].at,
      validTo: null,
      magnitude: last.magnitude,
      unit: last.unit,
      depthKm: null,
      sourceUrl: eventPage,
      quality: p.closed ? 'closed' : 'open',
      sources: [...srcMap.values()],
      observations: obs,
      rawMetadata: {
        description: p.description,
        categories: p.categories,
        observationCount: obs.length,
        payloadRef: `eonet:${id}`,
      },
    });
  }
  return { events, skipped, invalid: [...new Set(invalid)] };
}

export function parseEonet(json: unknown, fetchedAt: string) {
  const col = EonetCollection.parse(json);
  return groupEonet(col.features, fetchedAt);
}
