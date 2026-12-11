'use client';
import { useQuery } from '@tanstack/react-query';
import type { CanonicalEvent, ProviderStatus, Warning } from '@terra/contracts';
import { useMemo } from 'react';
import { LAYERS, WINDOWS, type LayerId, type TimeWindow } from './layers';

export type EventsPayload = {
  data: CanonicalEvent[];
  fetchedAt: string;
  sourceUpdatedAt: string | null;
  stale: boolean;
  warnings: Warning[];
  providers: ProviderStatus[];
  total: number;
};

/** Floor to the minute so the query key (and CDN cache key) is stable within a minute. */
const floorMin = (t: number) => Math.floor(t / 60_000) * 60_000;

export type EventGroup = 'quakes' | 'eonet';
const GROUP_CATS: Record<EventGroup, string> = { quakes: 'earthquakes', eonet: 'wildfires,severeStorms,volcanoes,seaLakeIce' };

export function useEventsQuery(window: TimeWindow, group: EventGroup, enabled: boolean) {
  return useQuery<EventsPayload>({
    queryKey: ['events', group, window],
    enabled,
    queryFn: async ({ signal }) => {
      const from = new Date(floorMin(Date.now()) - WINDOWS[window].ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const res = await fetch(`/api/events?category=${GROUP_CATS[group]}&from=${from}&limit=10000`, { signal });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.data) throw new Error(body?.message ?? body?.error ?? `HTTP ${res.status}`);
      return body as EventsPayload;
    },
    refetchInterval: group === 'quakes' ? 60_000 : 15 * 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
    retry: 2,
    placeholderData: (prev) => prev,
  });
}

/** Events visible under current layer toggles, magnitude filter and playback cursor. */
export function useVisibleEvents(data: CanonicalEvent[] | undefined, active: LayerId[], minMag: number, cursor: number | null) {
  return useMemo(() => {
    if (!data) return [];
    const cats = new Set(LAYERS.filter((l) => active.includes(l.id)).flatMap((l) => l.categories));
    return data.filter((e) => {
      if (!cats.has(e.category)) return false;
      if (e.category === 'earthquakes' && minMag > 0 && (e.magnitude ?? -Infinity) < minMag) return false;
      // Playback: earthquakes appear at origin time; EONET events from their first observation.
      if (cursor != null && Date.parse(e.validFrom ?? e.observedAt) > cursor) return false;
      return true;
    });
  }, [data, active, minMag, cursor]);
}
