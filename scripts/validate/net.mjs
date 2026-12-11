import { chromium } from '@playwright/test';
const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'], proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } });
const p = await b.newPage();
p.on('response', (r) => { if (r.status() >= 400) console.log(r.status(), r.url().slice(0, 160)); });
await p.goto(process.argv[2] ?? 'http://localhost:3100/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(12000);
await b.close();
