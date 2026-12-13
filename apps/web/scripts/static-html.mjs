// After `opennextjs-cloudflare build`: publish the prerendered HTML of fully static routes as Workers
// static assets, so Cloudflare serves them directly (assets are matched before the Worker runs).
// This removes per-request SSR on the Worker for pages (QA M1: intermittent 500 / 503 "1102"
// resource-limit errors). API routes and anything not listed still go to the Worker.
// Client-side navigations that fetch `?_rsc` for these paths receive HTML and Next.js falls back to a
// normal (full) navigation, which is the documented behaviour for non-RSC responses.
import { copyFile, readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const app = '.next/server/app';
const out = '.open-next/assets';
const routes = { index: 'index.html', monitor: 'monitor.html', observe: 'observe.html', satellites: 'satellites.html', about: 'about.html', analytics: 'analytics.html', philippines: 'philippines.html' };
const manifest = JSON.parse(await readFile('.next/prerender-manifest.json', 'utf8'));
for (const [name, file] of Object.entries(routes)) {
  const route = name === 'index' ? '/' : `/${name}`;
  if (!manifest.routes[route]) throw new Error(`${route} is not prerendered; refusing to publish a stale copy`);
  await access(join(app, `${name}.html`));
  await copyFile(join(app, `${name}.html`), join(out, file));
  console.log(`static: ${route} -> ${file}`);
}
// Headers (Cloudflare `_headers` applies to static assets, which now include every page).
// Each page gets its own Content-Security-Policy listing the SHA-256 of its inline Next.js scripts, so no
// 'unsafe-inline' is needed for scripts. Styles keep 'unsafe-inline' (React style attributes). The browser
// only contacts this origin and NASA GIBS (map tiles); every other provider is called server-side.
const GIBS = 'https://gibs.earthdata.nasa.gov';
// Cloudflare Web Analytics (enabled on the zone) injects its beacon into HTML at the edge and reports to
// cloudflareinsights.com. Allow exactly those two hosts so the owner's analytics keep working under the CSP.
const CF_BEACON = 'https://static.cloudflareinsights.com';
const CF_RUM = 'https://cloudflareinsights.com';
const cspFor = (html) => {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  return [
    "default-src 'self'",
    // 'wasm-unsafe-eval' permits WebAssembly compilation only (Cesium's mesh decoder), never JS eval.
    `script-src 'self' 'wasm-unsafe-eval' ${CF_BEACON} ${[...new Set(hashes)].join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${GIBS}`,
    `connect-src 'self' ${GIBS} ${CF_RUM}`,
    "worker-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');
};
const headersPath = join(out, '_headers');
let headers = await readFile(headersPath, 'utf8').catch(() => '');
if (!headers.includes('# terra-html')) {
  headers += `\n# terra-security\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()\n  Strict-Transport-Security: max-age=31536000\n  X-Frame-Options: DENY\n  Cross-Origin-Opener-Policy: same-origin\n`;
  headers += `\n# terra-html (revalidate on every deploy; per-page CSP)\n`;
  for (const [name, file] of Object.entries(routes)) {
    const csp = cspFor(await readFile(join(out, file), 'utf8'));
    if (csp.length > 1900) throw new Error(`CSP for ${file} is ${csp.length} chars; Cloudflare _headers lines are limited to 2000`);
    for (const path of name === 'index' ? ['/', '/index.html'] : [`/${name}`, `/${file}`])
      headers += `${path}\n  Cache-Control: public, max-age=0, must-revalidate\n  Content-Security-Policy: ${csp}\n`;
  }
  await writeFile(headersPath, headers);
  console.log('headers: per-page CSP written');
}
