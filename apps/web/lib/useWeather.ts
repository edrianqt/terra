'use client';
import { useQuery } from '@tanstack/react-query';
import { decodeFields, type FieldHeader } from './fieldsFormat';
import type { PointConditions } from './server/point';

export type GfsField = { header: FieldHeader; u: Float32Array; v: Float32Array; t: Float32Array; stale: boolean };

export function useGfs(enabled: boolean) {
  return useQuery<GfsField>({
    queryKey: ['gfs'],
    enabled,
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/fields/gfs', { signal });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        throw new Error(b?.message ?? `HTTP ${res.status}`);
      }
      const { header, data } = decodeFields(await res.arrayBuffer());
      return { header, u: data.u10, v: data.v10, t: data.t2m, stale: res.headers.get('X-Terra-Stale') === 'true' };
    },
    staleTime: 15 * 60_000,
    refetchInterval: 30 * 60_000,
    retry: 1,
  });
}

export function usePrecipDate(enabled: boolean) {
  return useQuery<{ date: string; stale: boolean }>({
    queryKey: ['imerg-date'],
    enabled,
    queryFn: async ({ signal }) => {
      const res = await fetch('/api/imagery/latest?layer=IMERG_Precipitation_Rate', { signal });
      const b = await res.json();
      if (!res.ok) throw new Error(b?.message ?? `HTTP ${res.status}`);
      return b;
    },
    staleTime: 30 * 60_000,
  });
}

export type FiresPayload = { available: boolean; reason?: string; source?: string; sourceUpdatedAt?: string | null; data: Array<{ lon: number; lat: number; frpMW: number | null; acquiredAt: string; confidence: string }> };
export function useFires(enabled: boolean) {
  return useQuery<FiresPayload>({
    queryKey: ['fires'],
    enabled,
    queryFn: async ({ signal }) => (await fetch('/api/fires', { signal })).json(),
    staleTime: 10 * 60_000,
    refetchInterval: 30 * 60_000,
  });
}

export function usePoint(p: { lon: number; lat: number } | null) {
  return useQuery<PointConditions & { stale: boolean }>({
    queryKey: ['point', p?.lon.toFixed(2), p?.lat.toFixed(2)],
    enabled: !!p,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/point?lon=${p!.lon.toFixed(3)}&lat=${p!.lat.toFixed(3)}`, { signal });
      const b = await res.json();
      if (!res.ok) throw new Error(b?.message ?? `HTTP ${res.status}`);
      return { ...b.data, stale: b.stale };
    },
    staleTime: (q) => q.state.data?.stale ? 0 : 10 * 60_000,
    refetchInterval: (q) => q.state.data?.stale ? 60_000 : 15 * 60_000,
  });
}
