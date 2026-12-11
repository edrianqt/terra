import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

// Pages are prerendered once at build and never revalidated; serve them from Workers static assets.
// API responses are cached in-isolate (lib/server/fetcher.ts) and at the edge via Cache-Control s-maxage.
// `use cache` (composable cache) is deliberately not used; this cache does not support it.
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache, enableCacheInterception: true });
