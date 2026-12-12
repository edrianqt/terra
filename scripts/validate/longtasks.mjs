// Long tasks (>50 ms) and their total over a window, for a given URL. Usage: node longtasks.mjs URL SECONDS
import { chromium } from '@playwright/test';
const [, , url, secs = '45'] = process.argv;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.addInitScript(() => {
  window.__lt = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push(Math.round(e.duration)))).observe({ type: 'longtask', buffered: true });
});
await p.goto(url);
await p.waitForTimeout(+secs * 1000);
const lt = await p.evaluate(() => window.__lt);
const heap = await p.evaluate(() => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6));
console.log(JSON.stringify({ url, longTasks: lt.length, totalMs: lt.reduce((a, c) => a + c, 0), maxMs: Math.max(0, ...lt), over1s: lt.filter((x) => x > 1000).length, heapMB: heap }));
await b.close();
