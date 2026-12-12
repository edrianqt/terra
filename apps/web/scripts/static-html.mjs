// After `opennextjs-cloudflare build`: publish the prerendered HTML of fully static routes as Workers
// static assets, so Cloudflare serves them directly (assets are matched before the Worker runs).
// This removes per-request SSR on the Worker for pages (QA M1: intermittent 500 / 503 "1102"
// resource-limit errors). API routes and anything not listed still go to the Worker.
// Client-side navigations that fetch `?_rsc` for these paths receive HTML and Next.js falls back to a
// normal (full) navigation, which is the documented behaviour for non-RSC responses.
import { copyFile, readFile, writeFile, access } from 'node:fs/promises';
import { join } from 'node:path';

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
// HTML must revalidate on every deploy; hashed assets stay immutable.
const headersPath = join(out, '_headers');
let headers = await readFile(headersPath, 'utf8').catch(() => '');
if (!headers.includes('# terra-html')) {
  headers += `\n# terra-security\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n`;
  headers += `\n# terra-html\n/*.html\n  Cache-Control: public, max-age=0, must-revalidate\n/\n  Cache-Control: public, max-age=0, must-revalidate\n`;
  for (const n of Object.keys(routes).filter((n) => n !== 'index')) headers += `/${n}\n  Cache-Control: public, max-age=0, must-revalidate\n`;
  await writeFile(headersPath, headers);
}
