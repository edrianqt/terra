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
  { id: 'weather', label: 'Weather', categories: [], source: 'NOAA GFS 1° (wind, temperature) · NASA GPM IMERG (precipitation) · Open-Meteo (point)', attribution: 'NOAA NCEP · NASA GIBS · Open-Meteo (CC BY 4.0)', units: 'm/s · °C · mm/hr', refresh: 'GFS every 6 h run, checked every 30 min · IMERG daily', unavailable: null, phase: 3 },
  { id: 'cyclones', label: 'Cyclones', categories: ['severeStorms'], source: 'NOAA IBTrACS (active best tracks) · NOAA NHC · NASA EONET', attribution: 'NOAA NCEI IBTrACS · NOAA NHC · NASA EONET', units: 'wind kt (source agency stated)', refresh: 'tracks hourly · EONET 15 min', unavailable: null, phase: 4 },
  { id: 'volcanoes', label: 'Volcanoes', categories: ['volcanoes'], source: 'NASA EONET (Smithsonian GVP / SIVolcano)', attribution: 'NASA EONET', units: '—', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'seaLakeIce', label: 'Sea & lake ice', categories: ['seaLakeIce'], source: 'NASA EONET (U.S. National Ice Center)', attribution: 'NASA EONET', units: 'area as reported (NM²)', refresh: 'polled every 15 min', unavailable: null, phase: 2 },
  { id: 'satellites', label: 'Satellites', categories: [], source: 'CelesTrak GP elements · satellite.js SGP4', attribution: 'CelesTrak', units: 'km altitude', refresh: 'elements cached 2 h', unavailable: null, phase: 4 },
  { id: 'imagery', label: 'Imagery', categories: [], source: 'NASA GIBS', attribution: 'NASA GIBS / EOSDIS', units: 'reflectance (true colour)', refresh: 'daily', unavailable: null, phase: 1 },
  { id: 'climate', label: 'Climate', categories: [], source: 'ERA5 (Copernicus C3S) via Open-Meteo', attribution: 'Contains modified Copernicus Climate Change Service information', units: '°C anomaly', refresh: 'monthly', unavailable: 'Not a globe layer. ERA5 temperature and rainfall anomalies for the Philippine region are charted on Analytics and Philippines; TERRA has not computed a global gridded anomaly field.', phase: 6 },
];

export const layerById = Object.fromEntries(LAYERS.map((l) => [l.id, l])) as Record<LayerId, LayerDef>;
export const layerForCategory = (c: Category): LayerId | null => LAYERS.find((l) => l.categories.includes(c))?.id ?? null;

export type BaseImagery = 'relief' | 'truecolor' | 'night' | 'bluemarble';
export const BASES: Record<BaseImagery, { label: string; layer: string; matrix: string; ext: string; dated: boolean; note: string }> = {
  relief: { label: 'Relief', layer: 'BlueMarble_ShadedRelief_Bathymetry', matrix: 'GoogleMapsCompatible_Level8', ext: 'jpeg', dated: false, note: 'NASA Blue Marble shaded relief + bathymetry (static composite)' },
  truecolor: { label: 'True colour', layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', matrix: 'GoogleMapsCompatible_Level9', ext: 'jpg', dated: true, note: 'NOAA-20 VIIRS corrected reflectance, daily mosaic (UTC date); gaps and clouds are real' },
  bluemarble: { label: 'Blue Marble', layer: 'BlueMarble_NextGeneration', matrix: 'GoogleMapsCompatible_Level8', ext: 'jpeg', dated: false, note: 'NASA Blue Marble Next Generation (static cloud-free composite)' },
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

/** Wind speed ramp (m/s) for particles; colours encode speed only, not warnings. */
export const WIND_STOPS = [
  { v: 0, color: '#438EFF' },
  { v: 5, color: '#4DE2BD' },
  { v: 10, color: '#F0F5FA' },
  { v: 15, color: '#FFB547' },
  { v: 20, color: '#FF5263' },
];
/** 2 m air temperature ramp (°C), perceptually ordered cool → warm. */
export const TEMP_STOPS = [
  { v: -40, color: '#2B1A5A' },
  { v: -20, color: '#3B4CC0' },
  { v: 0, color: '#8DB0FE' },
  { v: 10, color: '#DDDDDD' },
  { v: 20, color: '#F49A7B' },
  { v: 30, color: '#D44E41' },
  { v: 40, color: '#7A0F1E' },
];
/** Sampled from the GIBS colormap GPM_Precipitation_Rate.xml (rain, mm/hr), fixture 2026-12-11. */
export const PRECIP_LEGEND = { min: '0.1', max: '≥ 53', units: 'mm/hr', stops: ["#00764E", "#009F0F", "#68CB00", "#F5E000", "#FF6522", "#FA0000", "#960000", "#330000"] };
