import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:3100/?layers=weather&wx=wind&w=24h');
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(4000);
  console.log(await p.evaluate(() => { const c = document.querySelector('.wind-canvas'); if (!c) return 'no canvas'; const d = c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for (let i=3;i<d.length;i+=4) if (d[i]) n++; return `${c.width}x${c.height} display=${c.style.display} px=${n} rm=${matchMedia('(prefers-reduced-motion: reduce)').matches}`; }));
}
await p.screenshot({ path: '/tmp/shots/rm.png' });
await b.close();
