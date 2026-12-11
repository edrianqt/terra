import type { UseQueryResult } from '@tanstack/react-query';
import type { EventsPayload } from './useEvents';

/** Combine per-group event queries into one view model (data from all, worst-case freshness). */
export function mergeQueries(qs: Array<UseQueryResult<EventsPayload> | null>) {
  const on = qs.filter((q): q is UseQueryResult<EventsPayload> => !!q);
  const withData = on.filter((q) => q.data);
  const data: EventsPayload | undefined =
    withData.length === 0 && on.length > 0
      ? undefined
      : {
          data: withData.flatMap((q) => q.data!.data),
          fetchedAt: withData.map((q) => q.data!.fetchedAt).sort()[0] ?? new Date().toISOString(),
          sourceUpdatedAt: withData.map((q) => q.data!.sourceUpdatedAt).filter(Boolean).sort()[0] ?? null,
          stale: withData.some((q) => q.data!.stale),
          warnings: withData.flatMap((q) => q.data!.warnings),
          providers: withData.flatMap((q) => q.data!.providers),
          total: withData.reduce((n, q) => n + q.data!.total, 0),
        };
  const err = on.find((q) => q.isError);
  return { data, isError: !!err, error: err?.error ?? new Error(''), isLoading: on.some((q) => q.isLoading) };
}
