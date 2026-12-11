// Measures JS transferred for the monitor: shell (before the globe chunk) vs lazily loaded Cesium.
import { chromium } from '@playwright/test';
import { gzipSync } from 'node:zlib';
const url = process.argv[2] ?? 'http://localhost:3100/';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
const js = [];
p.on('response', async (r) => {
  if (!r.url().endsWith('.js') || !r.url().includes('/_next/')) return;
  try { const body = await r.body(); js.push({ url: r.url(), raw: body.length, gz: gzipSync(body).length, cesium: /Cesium|CESIUM_BASE_URL|czm_/.test(body.toString('latin1').slice(0, 2_000_000)) }); } catch {}
});
await p.goto(url, { waitUntil: 'load' });
await p.waitForTimeout(8000);
const shell = js.filter((j) => !j.cesium);
const ces = js.filter((j) => j.cesium);
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log(JSON.stringify({ shellFiles: shell.length, shellGzip: kb(shell.reduce((s, j) => s + j.gz, 0)), shellRaw: kb(shell.reduce((s, j) => s + j.raw, 0)), cesiumFiles: ces.length, cesiumGzip: kb(ces.reduce((s, j) => s + j.gz, 0)) }));
await b.close();
