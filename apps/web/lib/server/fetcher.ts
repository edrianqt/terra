// Upstream fetch with timeout, bounded retries with jitter, an allowlist, and a per-key
// last-good cache. Upstream failures never turn into invented data. The last good payload
// is returned with stale=true, or the error is surfaced.
const ALLOWED_HOSTS = new Set([
  'earthquake.usgs.gov',
  'eonet.gsfc.nasa.gov',
  'gibs.earthdata.nasa.gov',
  'nomads.ncep.noaa.gov',
  'api.open-meteo.com',
  'air-quality-api.open-meteo.com',
  'firms.modaps.eosdis.nasa.gov',
  'celestrak.org',
  'www.ncei.noaa.gov',
  'www.nhc.noaa.gov',
]);

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
  }
}

export async function fetchUpstream(url: string, { timeoutMs = 15_000, retries = 2, accept = 'application/json' } = {}): Promise<Response> {
  const host = new URL(url).host;
  if (!ALLOWED_HOSTS.has(host)) throw new UpstreamError(`host not allowlisted: ${host}`, null);
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': 'TERRA/0.1 (+https://terra.edrian.dev/about)', Accept: accept },
      });
      if (res.status === 429 || res.status >= 500) throw new UpstreamError(`${host} responded ${res.status}`, res.status);
      if (!res.ok) throw new UpstreamError(`${host} responded ${res.status}`, res.status); // 4xx: no retry
      return res;
    } catch (e) {
      lastErr = e;
      if (e instanceof UpstreamError && e.status !== null && e.status < 500 && e.status !== 429) break;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 300));
    }
  }
  throw lastErr instanceof UpstreamError ? lastErr : new UpstreamError(String((lastErr as Error)?.message ?? lastErr), null);
}

type Entry<T> = { value: T; fetchedAt: number; sourceUpdatedAt: string | null };
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<Entry<unknown>>>();

export type Cached<T> = Entry<T> & { stale: boolean; error: string | null };

/**
 * TTL cache with last-good fallback and request coalescing.
 * - fresh (age < ttl): return cached
 * - expired: refetch; on failure return last good with stale=true and the error
 * - nothing cached and refetch fails: throw
 */
export async function cached<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<{ value: T; sourceUpdatedAt: string | null }>,
): Promise<Cached<T>> {
  const hit = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (hit && now - hit.fetchedAt < ttlMs) return { ...hit, stale: false, error: null };
  let p = inflight.get(key) as Promise<Entry<T>> | undefined;
  if (!p) {
    p = load().then((r) => {
      const e: Entry<T> = { value: r.value, sourceUpdatedAt: r.sourceUpdatedAt, fetchedAt: Date.now() };
      store.set(key, e);
      return e;
    });
    inflight.set(key, p as Promise<Entry<unknown>>);
    p.finally(() => inflight.delete(key)).catch(() => {});
  }
  try {
    const e = await p;
    return { ...e, stale: false, error: null };
  } catch (err) {
    // Refetch failed after TTL expiry: serve last good, explicitly stale.
    if (hit) return { ...hit, stale: true, error: (err as Error).message };
    throw err;
  }
}

/** Test hook. */
export function __resetCache() {
  store.clear();
  inflight.clear();
}
