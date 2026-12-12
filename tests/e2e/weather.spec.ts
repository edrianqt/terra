import { expect, test, type Page } from '@playwright/test';

const SHOTS = '../../docs/screenshots/phase-3';
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;
async function openRail(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: 'Layers', exact: true }).click();
}
/** Non-transparent pixel count of the wind overlay canvas. */
const windPixels = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('.wind-canvas');
    if (!c || c.style.display === 'none') return 0;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });

test('wind particles draw from the live GFS field, with run + valid time shown', async ({ page }, info) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const gfs = page.waitForResponse((r) => r.url().includes('/api/fields/gfs'));
  await page.goto('/monitor?layers=weather&wx=wind&w=24h');
  expect((await gfs).status()).toBe(200);
  await openRail(page);
  await expect(page.getByText(/GFS run \d{4}-\d\d-\d\d \d\d:\d\dZ \+\d+ h/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Model forecast, not observations.')).toBeVisible();
  await expect.poll(() => windPixels(page), { timeout: 30_000 }).toBeGreaterThan(200);
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-wind.png` });
  expect(errs).toEqual([]);
});

test('temperature and precipitation layers show legends with units and dates', async ({ page }, info) => {
  await page.goto('/monitor?layers=weather&wx=temp,precip&w=24h');
  await openRail(page);
  await expect(page.getByText('Temperature °C')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Rain rate mm\/hr · NASA IMERG \d{4}-\d\d-\d\d/)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(6000);
  if (isMobile(page)) await page.getByRole('button', { name: 'Close layers' }).click();
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-temp-precip.png` });
});

test('clicking open ground probes Open-Meteo + GFS conditions at that point', async ({ page }) => {
  test.skip(isMobile(page), 'pointer probe tested on desktop/tablet');
  await page.goto('/monitor?layers=weather&wx=wind&w=24h');
  await expect.poll(() => windPixels(page), { timeout: 30_000 }).toBeGreaterThan(0);
  const box = (await page.locator('.globe-host canvas').first().boundingBox())!;
  const point = page.waitForResponse((r) => r.url().includes('/api/point'));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect((await point).status()).toBe(200);
  const card = page.getByRole('region', { name: 'Conditions at point' });
  await expect(card.getByText('Air temperature (2 m)')).toBeVisible({ timeout: 20_000 });
  await expect(card.getByText(/NOAA GFS here/)).toBeVisible();
  await expect(card.getByText(/total over the 15 min/)).toBeVisible();
  await card.getByRole('button', { name: 'Clear point' }).click();
  await expect(card).toHaveCount(0);
});

test('GFS outage → explicit unavailable message and no particles drawn', async ({ page }) => {
  await page.route('**/api/fields/gfs', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'GFS unavailable', message: 'NOMADS responded 503' }) }));
  await page.goto('/monitor?layers=weather&wx=wind&w=24h');
  await openRail(page);
  await expect(page.getByText(/GFS unavailable: NOMADS responded 503\. No field is drawn\./)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  expect(await windPixels(page)).toBe(0);
});

test('reduced motion → static wind direction ticks instead of animation', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'once');
  const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/monitor?layers=weather&wx=wind&w=24h');
  await expect.poll(() => windPixels(page), { timeout: 30_000 }).toBeGreaterThan(200);
  // Ticks are redrawn only when the globe re-renders (e.g. imagery tiles arriving); once the
  // scene settles, the frame must stay identical (no animation).
  await expect
    .poll(async () => {
      const a = await windPixels(page);
      await page.waitForTimeout(1500);
      return (await windPixels(page)) === a;
    }, { timeout: 45_000 })
    .toBe(true);
  await ctx.close();
});

test('FIRMS hotspots state the missing key instead of showing anything', async ({ page }) => {
  await page.goto('/monitor?layers=wildfires&w=7d');
  await openRail(page);
  await expect(page.getByText(/NASA FIRMS hotspots need a MAP_KEY/)).toBeVisible({ timeout: 30_000 });
});

test('point API validates input', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'once');
  expect((await request.get('/api/point?lon=500&lat=0')).status()).toBe(400);
  expect((await request.get('/api/imagery/latest?layer=../../etc')).status()).toBe(400);
});
