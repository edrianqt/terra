// Phase 8: lab performance per page (guide §12). Desktop 1440 and mobile 390 with 4× CPU throttling (CDP).
// - initial JS: compressed bytes of scripts transferred up to `load`, excluding the lazy Cesium chunk (≥ 1 MB)
// - LCP, CLS (PerformanceObserver, buffered), TBT (sum of long-task time over 50 ms until 10 s)
// - INP (lab): longest Event Timing duration for one typical interaction on the page, plus handlerMs = time in
//   TERRA's event handlers (processingEnd − processingStart). Under SwiftShader a globe frame takes ~0.8 s, so INP on
//   globe pages is dominated by software rendering; handlerMs is the part TERRA's code controls.
// GPU is SwiftShader (software), so frame rates here are NOT representative; real-device FPS is a manual check.
// Usage: node scripts/validate/vitals.mjs <baseURL>
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const PAGES = [
  ['/', (p) => p.getByRole('button', { name: /^(Wind|Quakes|Storms)/ }).first().click()],
  ['/monitor', (p) => p.getByRole('button', { name: /Volcanoes/ }).first().click()],
  ['/observe', (p) => p.getByRole('button', { name: 'Zoom in' }).click()],
  ['/satellites', (p) => p.getByRole('button', { name: 'Zoom in' }).click()],
  ['/analytics', (p) => p.getByRole('radio', { name: 'Philippines (PAR)' }).click()],
  ['/philippines', (p) => p.getByRole('radio', { name: '30D' }).click()],
  ['/about', null],
];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const rows = [];
for (const [label, w, h, cpu] of [['desktop', 1440, 900, 1], ['mobile', 390, 844, 4]]) {
  for (const [path, interact] of PAGES) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: label === 'mobile', hasTouch: label === 'mobile' });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await page.addInitScript(() => {
      const v = { lcp: 0, cls: 0, tbt: 0, inp: 0, proc: 0 };
      window.__v = v;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) v.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.startTime < 10_000) v.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) { v.inp = Math.max(v.inp, e.duration); v.proc = Math.max(v.proc, e.processingEnd - e.processingStart); } }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
    });
    let js = 0;
    let loaded = false;
    page.on('requestfinished', async (req) => {
      if (loaded || req.resourceType() !== 'script') return;
      const s = await req.sizes().catch(() => null);
      if (s && s.responseBodySize < 1_000_000) js += s.responseBodySize + s.responseHeadersSize;
    });
    await page.goto(base + path, { waitUntil: 'load' });
    loaded = true;
    await page.waitForTimeout(9000);
    if (interact) {
      await interact(page).catch(() => {});
      await page.waitForTimeout(1500);
    }
    const v = await page.evaluate(() => window.__v);
    rows.push({ device: label, path, jsKB: Math.round(js / 102.4) / 10, lcpMs: Math.round(v.lcp), cls: Math.round(v.cls * 1000) / 1000, tbtMs: Math.round(v.tbt), inpMs: interact ? Math.round(v.inp) : null, handlerMs: interact ? Math.round(v.proc) : null });
    await ctx.close();
  }
}
await browser.close();
console.table(rows);
const bad = rows.filter((r) => r.jsKB > 250 || r.lcpMs > 2500 || r.cls > 0.1 || (r.inpMs ?? 0) > 200);
console.log(bad.length ? `over target: ${bad.map((r) => `${r.device} ${r.path}`).join(', ')}` : 'all pages within the lab targets (JS ≤ 250 KB, LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms)');
