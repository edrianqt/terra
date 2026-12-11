'use client';
import { useQuery } from '@tanstack/react-query';
import type { TrackedSat } from './server/satellites';
import type { NhcStorm, Storm } from './server/cyclones';

export type GroupStatus = { group: string; ok: boolean; count: number; fetchedAt: string | null; sourceUpdatedAt: string | null; stale: boolean; error: string | null };
export type SatPayload = { data: TrackedSat[]; groups: GroupStatus[]; source: string; fetchedAt: string };
export type CyclonePayload = {
  ibtracs: { ok: boolean; stale: boolean; fetchedAt: string | null; sourceUpdatedAt: string | null; rejected: number; storms: Storm[]; error: string | null };
  nhc: { ok: boolean; fetchedAt: string | null; storms: NhcStorm[]; error: string | null };
};

const getJson = async <T,>(url: string, signal: AbortSignal): Promise<T> => {
  const r = await fetch(url, { signal });
  const b = await r.json().catch(() => null);
  if (!r.ok && !b) throw new Error(`HTTP ${r.status}`);
  if (r.status === 503) throw new Error(b?.groups?.map((g: GroupStatus) => g.error).join('; ') || b?.ibtracs?.error || 'unavailable');
  return b as T;
};

export const useSatellites = (enabled: boolean) =>
  useQuery<SatPayload>({ queryKey: ['satellites'], enabled, queryFn: ({ signal }) => getJson('/api/satellites', signal), staleTime: 30 * 60_000, refetchInterval: 60 * 60_000 });

export const useCyclones = (enabled: boolean) =>
  useQuery<CyclonePayload>({ queryKey: ['cyclones'], enabled, queryFn: ({ signal }) => getJson('/api/cyclones', signal), staleTime: 15 * 60_000, refetchInterval: 30 * 60_000 });
