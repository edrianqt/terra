import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Cache Components / PPR disabled: prerendered pages hung on the Workers runtime under @opennextjs/cloudflare 1.20.20 (DECISIONS D-010).
  transpilePackages: ['@terra/contracts', '@terra/geo-utils'],
  turbopack: {
    // satellite.js 7 re-exports an optional WASM propagator whose emscripten glue imports
    // node:module/fs/path/url behind an ENVIRONMENT_IS_NODE check. Stub them for browser bundles.
    resolveAlias: {
      ...Object.fromEntries(['node:module', 'node:fs', 'node:path', 'node:url', 'node:worker_threads'].map((m) => [m, { browser: './lib/empty-node.ts' }])),
      // The WASM builds themselves (package-internal imports) are never used by TERRA.
      '#wasm-single-thread': './lib/empty-node.ts',
      '#wasm-multi-thread': './lib/empty-node.ts',
    },
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
  // The monitor moved from / to /monitor (the landing page took /). Shared links keep working:
  // any / URL carrying monitor state redirects with its query string intact.
  async redirects() {
    return ['layers', 'sel', 'cam', 'w', 'minmag', 'base', 'wx'].map((key) => ({
      source: '/',
      has: [{ type: 'query' as const, key }],
      destination: '/monitor',
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        source: '/cesium/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        ],
      },
    ];
  },
};

export default nextConfig;
