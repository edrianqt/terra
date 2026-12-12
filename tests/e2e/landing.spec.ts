import { expect, test, type Page } from '@playwright/test';

const SHOTS = '../../docs/screenshots/landing';
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;

test('landing shows live system status, consoles and hologram with no errors', async ({ page }, info) => {
  test.setTimeout(180_000);
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Earth Intelligence' })).toBeVisible();
  const status = page.getByRole('region', { name: 'System status' });
  await expect(status.getByText(/System status: (all feeds live|\d of 6 feeds live)/i)).toBeVisible({ timeout: 45_000 });
  await expect(status.getByText(/Earthquakes · 24 h: \d+/i)).toBeVisible({ timeout: 30_000 });
  await expect(status.getByText(/Weather model: NOAA GFS 1° · run/i)).toBeVisible({ timeout: 45_000 });
  for (const h of ['Seismic activity · 24 h', 'Data feeds', 'Atmosphere · NOAA GFS', 'Tropical cyclones']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
  await expect(page.locator('.lp-globe canvas').first()).toBeVisible();
  // Callouts sit on real coordinates and hide on the far side; the globe turns once every ~105 s.
  await expect.poll(() => page.locator('.lp-callout[data-vis="1"]').count(), { timeout: 115_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(isMobile(page) ? 6000 : 10000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}.png`, fullPage: isMobile(page) });
  expect(errs).toEqual([]);
});

test('layer chips toggle hologram layers', async ({ page }) => {
  await page.goto('/');
  const temp = page.getByRole('button', { name: /Temp gradients/ });
  await expect(temp).toHaveAttribute('aria-pressed', 'false');
  await temp.click();
  await expect(temp).toHaveAttribute('aria-pressed', 'true');
  const wind = page.getByRole('button', { name: /Wind flow/ });
  await expect(wind).toHaveAttribute('aria-pressed', 'true');
  await wind.click();
  await expect(wind).toHaveAttribute('aria-pressed', 'false');
});

test('clicking open ocean on the globe dives into the monitor at that location', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'System status' }).getByText(/feeds live/i)).toBeVisible({ timeout: 45_000 });
  await page.waitForTimeout(2500);
  const box = (await page.locator('.lp-globe').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.4);
  await page.waitForURL(/\/monitor\?.*cam=-?\d+(\.\d+)?(,|%2C)-?\d+(\.\d+)?(,|%2C)3500000/, { timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'Global monitor' })).toBeVisible();
});

test('a callout opens the monitor with that event or storm selected', async ({ page }) => {
  await page.goto('/');
  test.setTimeout(180_000);
  const c = page.locator('.lp-callout[data-vis="1"]').first();
  await expect(c).toBeVisible({ timeout: 115_000 }); // anchors may be on the far side for part of a rotation
  await c.click({ force: true });
  await page.waitForURL(/\/monitor\?.*(sel=(usgs|trk):|cam=)/, { timeout: 20_000 });
});

test('a feed outage is reported in the status and feed console', async ({ page }) => {
  await page.route('**/api/satellites', (r) => r.fulfill({ status: 503, json: { data: [], groups: [{ group: 'stations', ok: false, count: 0, fetchedAt: null, sourceUpdatedAt: null, stale: true, error: 'CelesTrak responded 522' }] } }));
  await page.goto('/');
  const row = page.locator('.lp-feeds li', { hasText: 'CelesTrak orbits' });
  await expect(row).toContainText(/unavailable/i, { timeout: 45_000 });
  await expect(page.getByRole('region', { name: 'System status' }).getByText(/\d of 6 feeds live/i)).toBeVisible({ timeout: 45_000 });
});

test('old monitor links on / redirect to /monitor with their view intact', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'once');
  await page.goto('/?layers=volcanoes&w=7d');
  await expect(page).toHaveURL(/\/monitor\?layers=volcanoes&w=7d/);
});
