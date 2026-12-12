// Curated NASA GIBS layers for the Observation lab (client + server). IDs and tile matrices verified
// against the GIBS WMTS capabilities (epsg3857/best) on 2026-12-11/12.
export type ImageryLayerDef = {
  id: string;
  label: string;
  short: string;
  matrix: string;
  ext: 'jpg' | 'png';
  resolution: string;
  cadence: 'daily' | 'annual';
  description: string;
};

export const IMAGERY: ImageryLayerDef[] = [
  { id: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', label: 'True colour · NOAA-20 VIIRS', short: 'True colour (VIIRS)', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', resolution: '375 m', cadence: 'daily', description: 'Natural colour, as the eye would see it. Daily global mosaic of daytime passes.' },
  { id: 'MODIS_Aqua_CorrectedReflectance_TrueColor', label: 'True colour · Aqua MODIS (since 2002)', short: 'True colour (MODIS)', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', resolution: '250 m', cadence: 'daily', description: 'Natural colour from MODIS on Aqua, with the longest daily record here (since July 2002).' },
  { id: 'MODIS_Aqua_CorrectedReflectance_Bands721', label: 'False colour 7-2-1 · Aqua MODIS', short: 'False colour 7-2-1', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', resolution: '250–500 m', cadence: 'daily', description: 'Shortwave-infrared composite: water and flooding look dark blue or black, vegetation bright green, fresh burn scars red-brown, clouds cyan.' },
  { id: 'VIIRS_NOAA20_CorrectedReflectance_BandsM11-I2-I1', label: 'False colour M11-I2-I1 · NOAA-20 VIIRS', short: 'False colour (VIIRS)', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', resolution: '375–750 m', cadence: 'daily', description: 'VIIRS shortwave-infrared composite: burn scars red-brown, water dark, vegetation green.' },
  { id: 'MODIS_Terra_NDVI_8Day', label: 'Vegetation index (NDVI) · Terra MODIS', short: 'Vegetation (NDVI)', matrix: 'GoogleMapsCompatible_Level9', ext: 'png', resolution: '250 m', cadence: 'daily', description: '8-day NDVI composite: greener = denser, healthier vegetation.' },
  { id: 'IMERG_Precipitation_Rate', label: 'Precipitation rate · GPM IMERG', short: 'Precipitation', matrix: 'GoogleMapsCompatible_Level6', ext: 'png', resolution: '~10 km', cadence: 'daily', description: 'Satellite-estimated precipitation rate (mm/hr), daily.' },
  { id: 'VIIRS_Black_Marble', label: 'Night lights · VIIRS Black Marble', short: 'Night lights', matrix: 'GoogleMapsCompatible_Level8', ext: 'png', resolution: '500 m', cadence: 'annual', description: 'Annual cloud-free composite of light at night (2012 and 2016 only).' },
];
export const imageryById = Object.fromEntries(IMAGERY.map((l) => [l.id, l])) as Record<string, ImageryLayerDef>;

export type DomainInterval = { start: string; end: string; period: string };

/** Parse a GIBS DescribeDomains document: comma-separated ISO intervals "start/end/period" (gaps between). */
export function parseDomains(xml: string): DomainInterval[] {
  const dom = xml.match(/<Domain>([^<]+)<\/Domain>/)?.[1];
  if (!dom) return [];
  return dom
    .split(',')
    .map((s) => s.trim().split('/'))
    .filter((p) => p.length >= 2 && /^\d{4}-\d\d-\d\d/.test(p[0]))
    .map(([a, b, per]) => ({ start: a.slice(0, 10), end: (b ?? a).slice(0, 10), period: per ?? 'P1D' }));
}

/** True if `date` (YYYY-MM-DD) is an available time step. Annual layers (P1Y) only have their exact dates. */
export function isAvailable(intervals: DomainInterval[], date: string): boolean {
  return intervals.some((iv) => (iv.period === 'P1Y' ? iv.start === date || (date >= iv.start && date <= iv.end && date.slice(5) === iv.start.slice(5)) : date >= iv.start && date <= iv.end));
}

/** Nearest available date to `date` (ties → earlier), or null if the layer has no dates. */
export function nearestAvailable(intervals: DomainInterval[], date: string): string | null {
  if (!intervals.length) return null;
  if (isAvailable(intervals, date)) return date;
  const t = Date.parse(date);
  let best: string | null = null;
  let bestD = Infinity;
  for (const iv of intervals) {
    for (const c of [iv.start, iv.end]) {
      const d = Math.abs(Date.parse(c) - t);
      if (d < bestD || (d === bestD && best && c < best)) {
        bestD = d;
        best = c;
      }
    }
  }
  return best;
}

export const latestOf = (intervals: DomainInterval[]) => intervals.reduce<string | null>((m, iv) => (!m || iv.end > m ? iv.end : m), null);
export const earliestOf = (intervals: DomainInterval[]) => intervals.reduce<string | null>((m, iv) => (!m || iv.start < m ? iv.start : m), null);

export function tileUrl(l: ImageryLayerDef, date: string) {
  return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.id}/default/${date}/${l.matrix}/{z}/{y}/{x}.${l.ext}`;
}

/** Comparisons verified by inspecting the actual GIBS tiles for both dates (2026-12-12). */
export type Preset = { id: string; title: string; blurb: string; lon: number; lat: number; height: number; left: { layer: string; date: string }; right: { layer: string; date: string } };
export const PRESETS: Preset[] = [
  { id: 'kangaroo', title: 'Kangaroo Island bushfire scar (Australia)', blurb: 'Black Summer fires: green island on 14 Dec 2019; red-brown burn scar across its western half by 12 Jan 2020.', lon: 137.2, lat: -35.8, height: 900_000, left: { layer: 'MODIS_Aqua_CorrectedReflectance_Bands721', date: '2019-12-14' }, right: { layer: 'MODIS_Aqua_CorrectedReflectance_Bands721', date: '2020-01-12' } },
  { id: 'pakistan', title: 'Indus floods (Pakistan, 2022)', blurb: 'Dark-blue floodwater spreads west of the Indus between 4 and 31 August 2022 in false colour.', lon: 68.2, lat: 26.8, height: 1_600_000, left: { layer: 'MODIS_Aqua_CorrectedReflectance_Bands721', date: '2022-08-04' }, right: { layer: 'MODIS_Aqua_CorrectedReflectance_Bands721', date: '2022-08-31' } },
  { id: 'odette', title: 'Typhoon Odette / Rai (Philippines, 2021)', blurb: 'The same view on 10 and 16 December 2021: the typhoon’s eye over the central Philippines on the 16th.', lon: 124.0, lat: 10.0, height: 3_500_000, left: { layer: 'MODIS_Aqua_CorrectedReflectance_TrueColor', date: '2021-12-10' }, right: { layer: 'MODIS_Aqua_CorrectedReflectance_TrueColor', date: '2021-12-16' } },
  { id: 'lights', title: 'Night lights 2012 vs 2016 (Philippines)', blurb: 'NASA Black Marble annual composites; compare the extent and brightness of lit areas.', lon: 121.5, lat: 12.5, height: 2_800_000, left: { layer: 'VIIRS_Black_Marble', date: '2012-01-01' }, right: { layer: 'VIIRS_Black_Marble', date: '2016-01-01' } },
];
