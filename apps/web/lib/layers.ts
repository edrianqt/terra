import type { Category } from '@terra/contracts';

export type LayerId = 'earthquakes' | 'wildfires' | 'weather' | 'cyclones' | 'volcanoes' | 'seaLakeIce' | 'satellites' | 'imagery' | 'climate';

export type LayerDef = {
  id: LayerId;
  label: string;
  /** canonical categories this layer draws from /api/events */
  categories: Category[];
  source: string;
  attribution: string;
  units: string;
  refresh: string;
  /** null = available now; otherwise the honest reason it is not */
  unavailable: null | string;
  phase: number;
};

export const LAYERS: LayerDef[] = [
  { id: 'earthquakes', label: 'Earthquakes', categories: ['earthquakes'], source: 'USGS Earthquake Hazards Program', attribution: 'U.S. Geological Survey', units: 'magnitude (type as reported: ml, mb, mww…), depth km', refresh: 'feed polled every 60 s', unavailable: null, phase: 2 },
  { id: 'wildfires', label: 'Wildfires', categories: ['wildfires'], source: 'NASA EONET (GDACS, IRWIN…)', attribution: 'NASA EONET', units: 'area as reported (acres) when available', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'weather', label: 'Weather', categories: [], source: 'NOAA GFS (NOMADS) · Open-Meteo', attribution: 'NOAA · Open-Meteo (CC BY 4.0)', units: 'm/s, °C, mm/h', refresh: 'per model run', unavailable: 'Atmospheric fields arrive in Phase 3 (GFS u/v decoding). No placeholder animation is shown.', phase: 3 },
  { id: 'cyclones', label: 'Cyclones', categories: ['severeStorms'], source: 'NASA EONET (JTWC, NHC)', attribution: 'NASA EONET', units: 'wind as reported (kts)', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'volcanoes', label: 'Volcanoes', categories: ['volcanoes'], source: 'NASA EONET (Smithsonian GVP / SIVolcano)', attribution: 'NASA EONET', units: '—', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'seaLakeIce', label: 'Sea & lake ice', categories: ['seaLakeIce'], source: 'NASA EONET (U.S. National Ice Center)', attribution: 'NASA EONET', units: 'area as reported (NM²)', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'satellites', label: 'Satellites', categories: [], source: 'CelesTrak GP elements · satellite.js SGP4', attribution: 'CelesTrak', units: 'km altitude', refresh: 'elements cached 2 h', unavailable: 'Orbit propagation arrives in Phase 4.', phase: 4 },
  { id: 'imagery', label: 'Imagery', categories: [], source: 'NASA GIBS', attribution: 'NASA GIBS / EOSDIS', units: 'reflectance (true colour)', refresh: 'daily', unavailable: null, phase: 1 },
  { id: 'climate', label: 'Climate', categories: [], source: 'Copernicus C3S ERA5', attribution: 'Copernicus Climate Change Service', units: '°C anomaly', refresh: 'monthly', unavailable: 'Climate anomalies arrive in Phase 6 (Copernicus account required).', phase: 6 },
];

export const layerById = Object.fromEntries(LAYERS.map((l) => [l.id, l])) as Record<LayerId, LayerDef>;
export const layerForCategory = (c: Category): LayerId | null => LAYERS.find((l) => l.categories.includes(c))?.id ?? null;

export type BaseImagery = 'relief' | 'truecolor' | 'night';
export const BASES: Record<BaseImagery, { label: string; layer: string; matrix: string; ext: string; dated: boolean; note: string }> = {
  relief: { label: 'Relief', layer: 'BlueMarble_ShadedRelief_Bathymetry', matrix: 'GoogleMapsCompatible_Level8', ext: 'jpeg', dated: false, note: 'NASA Blue Marble shaded relief + bathymetry (static composite)' },
  truecolor: { label: 'True colour', layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', dated: true, note: 'NOAA-20 VIIRS corrected reflectance, daily mosaic (UTC date); gaps and clouds are real' },
  night: { label: 'Night lights', layer: 'VIIRS_Black_Marble', matrix: 'GoogleMapsCompatible_Level8', ext: 'png', dated: true, note: 'VIIRS Black Marble 2016 annual composite' },
};

export type TimeWindow = '24h' | '7d' | '30d';
export const WINDOWS: Record<TimeWindow, { label: string; ms: number; note: string | null }> = {
  '24h': { label: '24H', ms: 86_400_000, note: null },
  '7d': { label: '7D', ms: 7 * 86_400_000, note: null },
  '30d': { label: '30D', ms: 30 * 86_400_000, note: 'Earthquakes: USGS M2.5+ feed' },
};

/** Depth classes (USGS convention): shallow 0–70 km, intermediate 70–300 km, deep > 300 km. */
export const DEPTH_STOPS = [
  { km: 0, color: '#FFE08A', label: '0' },
  { km: 70, color: '#FF9F45', label: '70' },
  { km: 300, color: '#C77DFF', label: '300+' },
];
export const CATEGORY_STYLE: Record<string, { color: string; glyph: 'circle' | 'triangle' | 'diamond' | 'square' | 'spiral' }> = {
  earthquakes: { color: '#FFB547', glyph: 'circle' },
  wildfires: { color: '#FF7A45', glyph: 'diamond' },
  severeStorms: { color: '#438EFF', glyph: 'spiral' },
  volcanoes: { color: '#FF5263', glyph: 'triangle' },
  seaLakeIce: { color: '#A9D8FF', glyph: 'square' },
};
