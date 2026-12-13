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
  const u = new URL(url);
  const host = u.host;
  if (u.protocol !== 'https:') throw new UpstreamError(`only https upstreams are allowed: ${u.protocol}//${host}`, null);
  if (u.username || u.password) throw new UpstreamError('credentials in upstream URLs are not allowed', null);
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

type CacheLike = { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> };
const edge = () => (globalThis as unknown as { caches?: { default?: CacheLike } }).caches?.default;
const edgeKey = (key: string) => new Request(`https://terra.edrian.dev/__terra-cache/${encodeURIComponent(key)}`);

/** Read a persisted entry from the Workers Cache API (shared by isolates in a data centre). */
async function readPersisted<T>(key: string): Promise<Entry<T> | null> {
  const c = edge();
  if (!c) return null;
  try {
    const res = await c.match(edgeKey(key));
    return res ? ((await res.json()) as Entry<T>) : null;
  } catch {
    return null;
  }
}
async function writePersisted<T>(key: string, e: Entry<T>) {
  const c = edge();
  if (!c) return;
  try {
    await c.put(edgeKey(key), new Response(JSON.stringify(e), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } }));
  } catch {
    /* best effort */
  }
}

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
  opts: { persist?: boolean } = {},
): Promise<Cached<T>> {
  let hit = store.get(key) as Entry<T> | undefined;
  const now = Date.now();
  if (hit && now - hit.fetchedAt < ttlMs) return { ...hit, stale: false, error: null };
  // Cold isolate: a fresh shared copy avoids an upstream call; an old one is kept as the last good.
  if (!hit && opts.persist) {
    const p = await readPersisted<T>(key);
    if (p) {
      if (now - p.fetchedAt < ttlMs) {
        store.set(key, p);
        return { ...p, stale: false, error: null };
      }
      hit = p;
    }
  }
  let p = inflight.get(key) as Promise<Entry<T>> | undefined;
  if (!p) {
    p = load().then((r) => {
      const e: Entry<T> = { value: r.value, sourceUpdatedAt: r.sourceUpdatedAt, fetchedAt: Date.now() };
      store.set(key, e);
      if (opts.persist) void writePersisted(key, e);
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
