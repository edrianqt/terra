'use client';
import { useQuery } from '@tanstack/react-query';

/** Active-event counts per EONET category, without downloading the events (limit=1, read `total`). */
export function useEventCounts(categories: string[], windowMs: number) {
  return useQuery<Record<string, number>>({
    queryKey: ['event-counts', categories.join(','), windowMs],
    queryFn: async ({ signal }) => {
      const from = new Date(Math.floor((Date.now() - windowMs) / 60_000) * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const entries = await Promise.all(
        categories.map(async (c) => {
          const r = await fetch(`/api/events?category=${c}&from=${from}&limit=1`, { signal });
          const b = await r.json();
          if (!r.ok) throw new Error(b?.message ?? `HTTP ${r.status}`);
          return [c, b.total as number] as const;
        }),
      );
      return Object.fromEntries(entries);
    },
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
    retry: 2,
  });
}
