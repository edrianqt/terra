import { chromium } from '@playwright/test';
const [, , url = 'https://terra.edrian.dev/', w = '390', h = '844'] = process.argv;
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'], proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await p.goto(url);
for (let i = 0; i < 6; i++) {
  await p.waitForTimeout(8000);
  console.log(await p.evaluate(() => {
    const els = [...document.querySelectorAll('.lp-callout')];
    const g = document.querySelector('.lp-globe')?.getBoundingClientRect();
    return `globe ${Math.round(g?.width ?? 0)}x${Math.round(g?.height ?? 0)} callouts=${els.length} ` + els.map((e) => `${e.querySelector('.lbl')?.textContent?.slice(0, 22)}:${e.getAttribute('data-vis')}:${e.style.transform}`).join(' | ');
  }));
}
await b.close();
