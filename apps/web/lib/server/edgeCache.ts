// Cloudflare's CDN does not cache Worker responses by Cache-Control alone, so we use the
// Workers Cache API (caches.default) when it exists. In Node (dev/tests) this is a no-op.
type CacheLike = { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> };

export async function edgeCached(request: Request, make: () => Promise<Response>): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default?: CacheLike } }).caches?.default;
  if (!cache) return make();
  const key = new Request(new URL(request.url).toString(), { method: 'GET' });
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) return hit;
  const res = await make();
  if (res.ok && /s-maxage=\d+/.test(res.headers.get('Cache-Control') ?? '')) await cache.put(key, res.clone()).catch(() => {});
  return res;
}
