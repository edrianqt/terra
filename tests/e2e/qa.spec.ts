import { expect, test, type Page } from '@playwright/test';

// Regression tests for the independent QA audit of 2026-12-12 (IDs from that report).
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;

test('M2/M4: no horizontal overflow and the header sits at the top on every page', async ({ page }) => {
  test.setTimeout(150_000);
  for (const path of ['/', '/monitor', '/observe', '/satellites', '/about', '/analytics', '/philippines']) {
    await page.goto(path);
    await page.waitForTimeout(path === '/' ? 6000 : 1500);
    const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, vw: document.documentElement.clientWidth }));
    expect(m.sw, `${path} scrollWidth`).toBeLessThanOrEqual(m.vw + 1);
    const header = page.locator('header').first();
    const box = (await header.boundingBox())!;
    expect(box.y, `${path} header y`).toBeLessThan(80);
  }
});

test('M3: every section is reachable from the compact menu on tablet/phone', async ({ page }) => {
  test.skip(!isMobile(page), 'compact menu is for ≤900 px');
  await page.goto('/about');
  await page.getByText('Menu', { exact: true }).click();
  for (const name of ['Monitor', 'Observe', 'Analytics', 'Satellites', 'Philippines', 'About']) await expect(page.getByRole('navigation', { name: 'Sections (menu)' }).getByRole('link', { name })).toBeVisible();
  await page.getByRole('navigation', { name: 'Sections (menu)' }).getByRole('link', { name: 'Philippines' }).click();
  await expect(page).toHaveURL(/\/philippines$/);
});

test('m7: layer drawer is a dialog — focus moves in, Escape closes and returns focus', async ({ page }) => {
  test.skip(!isMobile(page), 'drawer is mobile/tablet only');
  await page.goto('/monitor?layers=earthquakes');
  const fab = page.getByRole('button', { name: 'Layers', exact: true });
  await fab.click();
  await expect(page.getByRole('dialog', { name: 'Data layers and filters' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close layers' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(fab).toBeFocused();
  // sheet handle states are labelled by their action and expose aria-expanded
  const handle = page.locator('.sheet-handle');
  await expect(handle).toHaveAttribute('aria-expanded', 'false');
  await handle.click();
  await expect(handle).toHaveAttribute('aria-label', 'Expand panel to full height');
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
});

test('m3: timeline playback does not shift the event list', async ({ page }) => {
  test.skip(isMobile(page), 'desktop layout');
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await expect(page.locator('.evlist-ul .ev').first()).toBeVisible({ timeout: 30_000 });
  const firstBefore = await page.locator('.evlist-ul .ev .ev-title').first().textContent();
  await page.evaluate(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => ((window as unknown as { __cls: number }).__cls += (e as unknown as { value: number }).value))).observe({ type: 'layout-shift' });
  });
  await page.getByRole('button', { name: /Play events/ }).click();
  await page.waitForTimeout(6000);
  const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
  expect(cls).toBeLessThan(0.1);
  expect(await page.locator('.evlist-ul .ev .ev-title').first().textContent()).toBe(firstBefore); // same row on top (relative-time text may tick)
});

test('m10: skip links jump past the event list to the timeline', async ({ page }) => {
  test.skip(isMobile(page), 'desktop keyboard path');
  await page.goto('/monitor?layers=earthquakes');
  // The static shell has a focusable header before the interactive skip links mount.
  const eventsLink = page.getByRole('link', { name: 'Skip to event list' });
  await expect(eventsLink).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(eventsLink).toBeFocused();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to timeline' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#timeline')).toBeFocused();
});
