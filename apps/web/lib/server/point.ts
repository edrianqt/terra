import { z } from 'zod';
import { cached, fetchUpstream } from './fetcher';

const VARS = ['temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'precipitation', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'] as const;
const AQ = ['pm2_5', 'pm10', 'us_aqi'] as const;

const OmCurrent = (keys: readonly string[]) =>
  z.object({
    latitude: z.number(),
    longitude: z.number(),
    elevation: z.number().nullable().optional(),
    current_units: z.record(z.string(), z.string()),
    current: z.object({ time: z.string(), interval: z.number() }).catchall(z.number().nullable()).refine((c) => keys.every((k) => k in c), 'missing variables'),
  });
export const OmForecast = OmCurrent(VARS);
export const OmAirQuality = OmCurrent(AQ);

export type PointReading = { key: string; label: string; value: number | null; unit: string; note?: string };
export type PointConditions = {
  requested: { lon: number; lat: number };
  gridPoint: { lon: number; lat: number; elevationM: number | null };
  weather: { time: string; intervalS: number; readings: PointReading[] } | null;
  air: { time: string; intervalS: number; readings: PointReading[] } | null;
  errors: string[];
  source: string;
  licence: string;
};

const LABEL: Record<string, string> = {
  temperature_2m: 'Air temperature (2 m)',
  apparent_temperature: 'Feels like',
  relative_humidity_2m: 'Relative humidity',
  wind_speed_10m: 'Wind speed (10 m)',
  wind_gusts_10m: 'Wind gusts (10 m)',
  wind_direction_10m: 'Wind from',
  pressure_msl: 'Pressure (sea level)',
  cloud_cover: 'Cloud cover',
  precipitation: 'Precipitation',
  pm2_5: 'PM2.5',
  pm10: 'PM10',
  us_aqi: 'US AQI',
};

const toIso = (t: string) => (t.length === 16 ? `${t}:00Z` : t);

export function readingsFrom(json: z.infer<ReturnType<typeof OmCurrent>>, keys: readonly string[]): PointReading[] {
  return keys.map((k) => {
    const r: PointReading = { key: k, label: LABEL[k] ?? k, value: (json.current[k] as number | null) ?? null, unit: json.current_units[k] ?? '' };
    // Open-Meteo "current" precipitation is the total over the preceding interval, not an instantaneous rate.
    if (k === 'precipitation') r.note = `total over the ${Math.round(json.current.interval / 60)} min before ${toIso(json.current.time)}`;
    if (k === 'wind_direction_10m') r.note = 'direction the wind blows from (meteorological)';
    return r;
  });
}

/** Coordinates are rounded to 0.05° (~5 km) for caching and to keep within the free API's non-commercial quota. */
export async function loadPoint(lon: number, lat: number): Promise<PointConditions> {
  const rl = (x: number) => Math.round(x * 20) / 20;
  const [qlon, qlat] = [rl(lon), rl(lat)];
  return (
    await cached(`point:${qlon},${qlat}`, 15 * 60_000, async () => {
      const q = `latitude=${qlat}&longitude=${qlon}&timezone=GMT`;
      const [w, a] = await Promise.allSettled([
        fetchUpstream(`https://api.open-meteo.com/v1/forecast?${q}&current=${VARS.join(',')}&wind_speed_unit=ms`).then(async (r) => OmForecast.parse(await r.json())),
        fetchUpstream(`https://air-quality-api.open-meteo.com/v1/air-quality?${q}&current=${AQ.join(',')}`).then(async (r) => OmAirQuality.parse(await r.json())),
      ]);
      if (w.status === 'rejected' && a.status === 'rejected') throw w.reason;
      const base = w.status === 'fulfilled' ? w.value : (a as PromiseFulfilledResult<z.infer<typeof OmAirQuality>>).value;
      const value: PointConditions = {
        requested: { lon: qlon, lat: qlat },
        gridPoint: { lon: base.longitude, lat: base.latitude, elevationM: base.elevation ?? null },
        weather: w.status === 'fulfilled' ? { time: toIso(w.value.current.time), intervalS: w.value.current.interval, readings: readingsFrom(w.value, VARS) } : null,
        air: a.status === 'fulfilled' ? { time: toIso(a.value.current.time), intervalS: a.value.current.interval, readings: readingsFrom(a.value, AQ) } : null,
        errors: [w, a].filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason?.message ?? r)),
        source: 'Open-Meteo (forecast model blend; current conditions are model values, not station observations)',
        licence: 'CC BY 4.0 · open-meteo.com',
      };
      return { value, sourceUpdatedAt: value.weather?.time ?? value.air?.time ?? null };
    })
  ).value;
}
