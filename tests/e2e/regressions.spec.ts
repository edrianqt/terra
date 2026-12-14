import { expect, test, type Page } from '@playwright/test';

async function withoutGl(page: Page) {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = new Proxy(original, {
      apply(target, canvas, args) {
        return /webgl/.test(args[0]) ? null : Reflect.apply(target, canvas, args);
      },
    });
  });
}

test('small screens keep Menu inside the viewport and sources scroll locally', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-390', 'small screens');
  await withoutGl(page);
  for (const path of ['/monitor', '/satellites', '/observe', '/philippines', '/about']) {
    await page.goto(path);
    if (path === '/observe') {
      await expect(page.getByText(/WebGL is not available/)).toBeVisible();
      await expect(page.locator('.obs-range,.obs-divider')).toHaveCount(0);
    }
    if (path === '/monitor' || path === '/satellites') await expect(page.locator('.topstatus')).toContainText(/updated|unavailable/i);
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 700 });
      const menu = page.getByText('Menu', { exact: true });
      await expect(menu).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(width + 1);
    }
  }
});

test('empty layer state survives a reload', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'desktop controls');
  await withoutGl(page);
  await page.goto('/monitor?layers=earthquakes');
  const btn = page.getByRole('button', { name: /^Earthquakes/ });
  await btn.click();
  await expect(page).toHaveURL(/layers=&/);
  await page.reload();
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
});

test('partial outage degrades the header', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'shared status');
  await withoutGl(page);
  await page.route('**/api/events?*wildfires*', r => r.fulfill({ status: 503, json: { error: 'offline' } }));
  await page.goto('/monitor?layers=earthquakes,volcanoes');
  await expect(page.locator('.topstatus')).toContainText('Degraded', { timeout: 30000 });
});

test('delayed 24H response never shows the previous 7D list as live', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'desktop list');
  await withoutGl(page);
  await page.goto('/monitor?layers=earthquakes&w=7d');
  const rows = page.locator('.evlist-ul .ev');
  await expect(rows.first()).toBeVisible({ timeout: 30000 });
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/api/events?*', async route => {
    await gate;
    await route.continue();
  });
  try {
    await page.getByRole('radio', { name: '24H' }).click();
    await expect(page.locator('.topstatus')).toContainText('Connecting');
    await expect(rows).toHaveCount(0);
  } finally {
    resume();
  }
  await expect(rows.first()).toBeVisible({ timeout: 30000 });
});

test('comparison reports failed imagery even with valid date metadata', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'shared comparison');
  await page.route('https://gibs.earthdata.nasa.gov/**', route => route.abort());
  await page.goto('/observe');
  await page.getByRole('button', { name: /Kangaroo Island/ }).click();
  await expect(page.locator('.obs-failure')).toContainText('tiles failed', { timeout: 40000 });
});

test('imagery failure leaves mobile attribution reachable', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-390', 'mobile attribution');
  await page.route('https://gibs.earthdata.nasa.gov/**', route => route.abort());
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await expect(page.getByText(/Imagery tiles failed/)).toBeVisible({ timeout: 40000 });
  const credit = page.getByRole('button', { name: 'Data attribution' });
  await credit.focus();
  await expect(credit).toBeFocused();
  await credit.click({ trial: true });
});
