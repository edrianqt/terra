'use client';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { EventsPayload } from './useEvents';
import { WINDOWS, type TimeWindow } from './layers';
import { eventInRegion, type Region } from './regions';

const floorMin = (t: number) => Math.floor(t / 60_000) * 60_000;

/** Events inside a region: the server filters by the region's bounding box, the client by its exact polygon. */
export function useRegionEvents(region: Region, window: TimeWindow) {
  const q = useQuery<EventsPayload>({
    queryKey: ['region-events', region.id, window],
    queryFn: async ({ signal }) => {
      const from = new Date(floorMin(Date.now()) - WINDOWS[window].ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const res = await fetch(`/api/events?category=earthquakes,volcanoes,severeStorms,wildfires,seaLakeIce&from=${from}&bbox=${region.bbox.join(',')}&limit=10000`, { signal });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.data) throw new Error(body?.message ?? body?.error ?? `HTTP ${res.status}`);
      return body as EventsPayload;
    },
    refetchInterval: 120_000,
    staleTime: 60_000,
    retry: 2,
    placeholderData: (prev) => prev,
  });
  const events = useMemo(() => q.data?.data.filter((e) => eventInRegion(region, e)) ?? [], [q.data, region]);
  return { ...q, events };
}
