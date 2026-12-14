// TERRA canonical contracts (Build Guide §08).
// Shared by the Next.js MVP route handlers and, later, the ASP.NET Core API.
// Rules: GeoJSON WGS84 (lon, lat order); UTC ISO 8601 timestamps; nullable fields stay null;
// source-specific units are preserved; original payload is referenced, not discarded.
import { z } from 'zod';

const isoUtc = z.iso.datetime({ offset: false });

export const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).rest(z.number());

export const Geometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: Position }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(Position).min(2) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(Position).min(4)) }),
]);
export type Geometry = z.infer<typeof Geometry>;

export const ProviderId = z.enum(['usgs', 'eonet', 'firms', 'ibtracs', 'nhc', 'celestrak']);
export type ProviderId = z.infer<typeof ProviderId>;

/** Top-level TERRA categories (rail). EONET sub-categories are kept in rawMetadata.categories. */
export const Category = z.enum([
  'earthquakes', 'wildfires', 'severeStorms', 'volcanoes', 'seaLakeIce', 'floods', 'drought',
  'dustHaze', 'landslides', 'manmade', 'snow', 'tempExtremes', 'waterColor',
]);
export type Category = z.infer<typeof Category>;

export const Observation = z.object({
  at: isoUtc,
  geometry: Geometry,
  magnitude: z.number().nullable(),
  unit: z.string().nullable(),
});
export type Observation = z.infer<typeof Observation>;

export const SourceLink = z.object({ id: z.string(), label: z.string(), url: z.url() });
export type SourceLink = z.infer<typeof SourceLink>;

export const CanonicalEvent = z.object({
  /** `${provider}:${providerId}` — stable across revisions. */
  id: z.string().min(3),
  provider: ProviderId,
  providerId: z.string().min(1),
  category: Category,
  title: z.string(),
  geometry: Geometry,
  observedAt: isoUtc,
  updatedAt: isoUtc.nullable(),
  fetchedAt: isoUtc,
  validFrom: isoUtc.nullable(),
  validTo: isoUtc.nullable(),
  magnitude: z.number().nullable(),
  /** Exactly as the provider states it (e.g. "mww", "ml", "acres", "kts", "NM^2"). */
  unit: z.string().nullable(),
  depthKm: z.number().nullable(),
  sourceUrl: z.url().nullable(),
  /** Provider quality/status flag verbatim (e.g. USGS "reviewed" | "automatic"; EONET "open"). */
  quality: z.string().nullable(),
  sources: z.array(SourceLink),
  observations: z.array(Observation),
  rawMetadata: z.record(z.string(), z.unknown()),
});
export type CanonicalEvent = z.infer<typeof CanonicalEvent>;

export const Warning = z.object({ provider: z.string(), code: z.string(), message: z.string() });
export type Warning = z.infer<typeof Warning>;

export const ProviderStatus = z.object({
  provider: ProviderId,
  ok: z.boolean(),
  count: z.number().int().nonnegative(),
  fetchedAt: isoUtc.nullable(),
  sourceUpdatedAt: isoUtc.nullable(),
  stale: z.boolean(),
  error: z.string().nullable(),
});
export type ProviderStatus = z.infer<typeof ProviderStatus>;

/** Envelope for every /api response (§08: data + fetchedAt, sourceUpdatedAt, stale, nextCursor, warnings). */
export const envelope = <T extends z.ZodType>(data: T) =>
  z.object({
    data,
    fetchedAt: isoUtc,
    sourceUpdatedAt: isoUtc.nullable(),
    stale: z.boolean(),
    nextCursor: z.string().nullable(),
    warnings: z.array(Warning),
    providers: z.array(ProviderStatus).optional(),
  });

export const EventsResponse = envelope(z.array(CanonicalEvent));
export type EventsResponse = z.infer<typeof EventsResponse>;

export const EventsQuery = z.object({
  bbox: z
    .string()
    .regex(/^-?\d+(\.\d+)?(,-?\d+(\.\d+)?){3}$/)
    .transform((s) => s.split(',').map(Number) as [number, number, number, number])
    .refine(([w, s, e, n]) => [w, e].every((x) => x >= -180 && x <= 180) && [s, n].every((y) => y >= -90 && y <= 90) && s <= n, 'bbox out of range')
    .optional(),
  from: isoUtc.optional(),
  to: isoUtc.optional(),
  category: z
    .string()
    .transform((s) => s.split(',').filter(Boolean))
    .pipe(z.array(Category).min(1))
    .optional(),
  minMagnitude: z.coerce.number().min(-2).max(10).optional(),
  cursor: z.string().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(10000).default(5000),
}).refine(({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to), {
  path: ['from'], message: 'from must not be later than to',
});
export type EventsQuery = z.infer<typeof EventsQuery>;

// ---------------- Provider payload schemas (validated before normalisation) ----------------

export const UsgsFeature = z.object({
  type: z.literal('Feature'),
  id: z.string(),
  properties: z.object({
    mag: z.number().nullable(),
    magType: z.string().nullable(),
    place: z.string().nullable(),
    time: z.number(),
    updated: z.number().nullable(),
    url: z.url(),
    detail: z.url().optional(),
    status: z.string().nullable(),
    tsunami: z.number().nullable(),
    sig: z.number().nullable(),
    net: z.string().nullable(),
    code: z.string().nullable(),
    ids: z.string().nullable(),
    alert: z.string().nullable(),
    felt: z.number().nullable(),
    mmi: z.number().nullable(),
    type: z.string(),
    title: z.string(),
  }),
  geometry: z.object({ type: z.literal('Point'), coordinates: z.tuple([z.number(), z.number(), z.number().nullable()]) }),
});
export type UsgsFeature = z.infer<typeof UsgsFeature>;

export const UsgsCollection = z.object({
  type: z.literal('FeatureCollection'),
  metadata: z.object({ generated: z.number(), url: z.string(), title: z.string(), count: z.number(), status: z.number() }),
  features: z.array(UsgsFeature),
});
export type UsgsCollection = z.infer<typeof UsgsCollection>;

export const EonetFeature = z.object({
  type: z.literal('Feature'),
  properties: z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    link: z.string(),
    closed: z.string().nullable(),
    date: z.string().optional(),
    geometryDates: z.array(z.string()).optional(),
    magnitudeValue: z.number().nullable().optional(),
    magnitudeUnit: z.string().nullable().optional(),
    categories: z.array(z.object({ id: z.string(), title: z.string() })).min(1),
    sources: z.array(z.object({ id: z.string(), url: z.string() })).optional(),
  }),
  geometry: z.discriminatedUnion('type', [
    z.object({ type: z.literal('Point'), coordinates: z.tuple([z.number(), z.number()]) }),
    z.object({ type: z.literal('LineString'), coordinates: z.array(z.tuple([z.number(), z.number()])) }),
    z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(z.tuple([z.number(), z.number()]))) }),
  ]),
});
export type EonetFeature = z.infer<typeof EonetFeature>;

export const EonetCollection = z.object({ type: z.literal('FeatureCollection'), features: z.array(EonetFeature) });
export type EonetCollection = z.infer<typeof EonetCollection>;
