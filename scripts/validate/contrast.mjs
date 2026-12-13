// Phase 8: worst-case text contrast where axe cannot decide (text over gradients, translucent panels, the globe).
// For each element axe marks "incomplete" for color-contrast, composite every background layer from the element up
// to the root (solid colours and gradient stops, with alpha) over BOTH a black and a white backdrop (satellite
// imagery can be either), and report the lowest ratio. WCAG 1.4.3: 4.5:1, or 3:1 for large text.
// Usage: node scripts/validate/contrast.mjs <baseURL>
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const pages = ['/', '/monitor?layers=earthquakes,wildfires&w=24h', '/observe', '/satellites', '/analytics?region=ph', '/philippines', '/about'];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const failures = [];
let measured = 0;
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h } });
  const page = await ctx.newPage();
  for (const p of pages) {
    await page.goto(base + p);
    await page.waitForTimeout(6000);
    const r = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    const targets = (r.incomplete.find((x) => x.id === 'color-contrast')?.nodes ?? []).map((n) => String(n.target.at(-1)));
    const res = await page.evaluate((sels) => {
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const [r, g, b, a = '1'] = m[1].split(/[ ,/]+/).filter(Boolean); return [Number(r), Number(g), Number(b), Number(a)]; };
      const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
      const out = [];
      for (const sel of sels) {
        const el = document.querySelector(sel);
        if (!el || !(el.textContent ?? '').trim()) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') continue;
        // Background layers from the element outwards; each layer may have several candidate colours (gradient stops).
        const layers = [];
        for (let n = el; n; n = n.parentElement) {
          const s = getComputedStyle(n);
          const cands = [];
          const bg = parse(s.backgroundColor);
          if (bg && bg[3] > 0) cands.push(bg);
          for (const m of s.backgroundImage.matchAll(/rgba?\([^)]+\)/g)) cands.push(parse(m[0]));
          const op = Number(s.opacity);
          if (cands.length) layers.push(cands.map((c) => [c[0], c[1], c[2], c[3] * op]));
        }
        let worst = Infinity;
        for (const backdrop of [[0, 0, 0, 1], [255, 255, 255, 1]]) {
          // combine: outermost layer first; for gradients take each stop (worst case)
          let combos = [backdrop];
          for (const layer of layers.slice().reverse()) combos = combos.flatMap((b) => layer.map((c) => over(c, b))).slice(0, 64);
          const fg0 = parse(cs.color);
          for (const b of combos) worst = Math.min(worst, ratio(over(fg0, b), b));
        }
        const size = parseFloat(cs.fontSize);
        const bold = Number(cs.fontWeight) >= 700;
        const large = size >= 24 || (bold && size >= 18.66);
        out.push({ sel, text: el.textContent.trim().slice(0, 30), worst: Math.round(worst * 100) / 100, need: large ? 3 : 4.5 });
      }
      return out;
    }, targets);
    measured += res.length;
    for (const x of res) if (x.worst < x.need) failures.push(`${w}px ${p} ${x.sel} "${x.text}" ${x.worst}:1 < ${x.need}:1`);
  }
  await ctx.close();
}
await browser.close();
console.log(`measured ${measured} elements axe could not decide`);
console.log(failures.length ? `${failures.length} below WCAG 1.4.3:\n${[...new Set(failures)].join('\n')}` : 'all meet WCAG 1.4.3 even over pure black and pure white backdrops');
process.exitCode = failures.length ? 1 : 0;
