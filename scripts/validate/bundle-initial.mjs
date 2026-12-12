// JS transferred up to the window load event (initial shell), excluding later prefetches and the lazy Cesium chunk.
import { chromium } from '@playwright/test';
import { gzipSync } from 'node:zlib';
const url = process.argv[2] ?? 'http://localhost:3100/';
const b = await chromium.launch();
const p = await b.newPage();
const js = [];
let loaded = false;
p.on('response', async (r) => {
  if (loaded || !r.url().endsWith('.js') || !r.url().includes('/_next/')) return;
  try { const body = await r.body(); if (!/CESIUM_BASE_URL|czm_/.test(body.toString('latin1').slice(0, 2e6))) js.push(gzipSync(body).length); } catch {}
});
await p.goto(url, { waitUntil: 'load' });
loaded = true;
await p.waitForTimeout(500);
console.log(JSON.stringify({ initialShellFiles: js.length, initialShellGzipKB: +(js.reduce((a, c) => a + c, 0) / 1024).toFixed(1) }));
await b.close();
