'use client';
import { useQuery } from '@tanstack/react-query';

export type MonthRow = {
  ym: string;
  t: number | null; tClim: number | null; tAnom: number | null; tWeight: number;
  p: number | null; pClim: number | null; pAnom: number | null; pPct: number | null; pWeight: number;
};
export type YearRow = { year: number; months: number; tAnom: number | null; pTotal: number | null; pPct: number | null };
export type CitySummary = {
  id: string; name: string; lat: number; lon: number; gridLat: number; gridLon: number; elevationM: number | null;
  last12: { from: string; to: string; tAnom: number | null; pPct: number | null };
  latest: { ym: string; t: number | null; tAnom: number | null; p: number | null; pPct: number | null };
  annual: Array<{ year: number; tAnom: number }>;
};
export type ClimateProduct = {
  meta: {
    title: string; dataset: string; access: string; accessUrl: string; licence: string; resolution: string; samplePoints: number;
    pointSpacing: string; baseline: string; units: { t: string; p: string }; period: { from: string; to: string }; weighting: string;
    rules: { minBaselineYears: number; minRegionWeight: number; incompleteMonths: string }; generated: string; caveats: string[];
  };
  region: {
    monthly: MonthRow[];
    annual: YearRow[];
    yearToDate: YearRow | null;
    trend: { perDecadeC: number; stdErrPerDecadeC: number | null; from: number; to: number; years: number; method: string };
    warmestYears: Array<{ year: number; tAnom: number }>;
    climatology: { t: number[]; p: number[] | null };
    lastFullYear: number;
  };
  cities?: CitySummary[];
};

/** Precomputed ERA5 anomaly products (static files built by scripts/climate/compute_anomalies.py). */
export const useClimate = (name: 'ph') =>
  useQuery<ClimateProduct>({
    queryKey: ['climate', name],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/data/climate/${name}.json`, { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    staleTime: Infinity,
  });

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtYm = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const signed = (x: number | null | undefined, d = 2, unit = '') => (x == null ? '—' : `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(d)}${unit}`);
