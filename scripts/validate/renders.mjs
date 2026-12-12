// Counts Cesium renders per second after the page settles (idle). Usage: node renders.mjs URL
import { chromium } from '@playwright/test';
const url = process.argv[2];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(url);
await p.waitForTimeout(40000);
const r = await p.evaluate(async () => {
  const v = window.__terra?.controller?.viewer;
  if (!v) return 'no viewer';
  let n = 0;
  const off = v.scene.postRender.addEventListener(() => n++);
  const tiles = [];
  const off2 = v.scene.globe.tileLoadProgressEvent.addEventListener((q) => tiles.push(q));
  await new Promise((r) => setTimeout(r, 10000));
  off(); off2();
  return { rendersPerSec: n / 10, tileQueueSamples: tiles.slice(-8), queueEvents: tiles.length };
});
console.log(url, JSON.stringify(r));
await b.close();
