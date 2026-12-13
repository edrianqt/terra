import { expect, test, type Page } from '@playwright/test';

// Phase 8 reliability + camera selection (guide §12): offline, WebGL loss, empty feed, camera follows selection.

const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;
async function openList(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: 'Expand panel' }).click();
}
async function waitLive(page: Page) {
  await expect(page.locator('.tag.live, .tag.warn')).toBeVisible({ timeout: 30_000 });
}

test('offline: the page says so, keeps the last data, and recovers when the connection returns', async ({ page, context }) => {
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await waitLive(page);
  await openList(page);
  const items = page.locator('.evlist-ul button.ev');
  await expect(items.first()).toBeVisible();
  const before = await items.count();

  await context.setOffline(true);
  await expect(page.getByRole('status').filter({ hasText: "You're offline" })).toBeVisible();
  expect(await items.count()).toBe(before); // last data stays, nothing is cleared or invented
  await context.setOffline(false);
  await expect(page.getByText("You're offline")).toHaveCount(0);
});

test('WebGL context loss: explicit message with a reload, the event list keeps working', async ({ page }) => {
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await waitLive(page);
  await expect(page.locator('.globe-host canvas')).toBeVisible();
  await page.waitForTimeout(3000);
  const lost = await page.evaluate(() => {
    const c = document.querySelector('.globe-host canvas') as HTMLCanvasElement;
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    const ext = gl?.getExtension('WEBGL_lose_context');
    ext?.loseContext();
    return !!ext;
  });
  test.skip(!lost, 'WEBGL_lose_context not available in this browser');
  await expect(page.getByText('The graphics context was lost')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload globe' })).toBeVisible();
  await openList(page);
  await page.locator('.evlist-ul button.ev').first().click();
  await expect(page.getByRole('region', { name: 'Event details' })).toBeVisible();
});

test('empty feed: an honest empty state, not an error and not stale data', async ({ page }) => {
  await page.route('**/api/events?**', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        data: [], fetchedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sourceUpdatedAt: null, stale: false, nextCursor: null, warnings: [],
        providers: [{ provider: 'usgs', ok: true, count: 0, fetchedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), sourceUpdatedAt: null, stale: false, error: null }],
      }),
    }),
  );
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await openList(page);
  await expect(page.getByText('No events match the current layers, filters and time window.')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.note.bad')).toHaveCount(0);
});

test('camera selection: choosing an event flies to it and the shared URL holds that view', async ({ page }) => {
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await waitLive(page);
  await openList(page);
  await page.locator('.evlist-ul button.ev').first().click();
  await expect.poll(() => new URL(page.url()).searchParams.get('sel')).toMatch(/^usgs:/);
  const id = new URL(page.url()).searchParams.get('sel')!;
  const ev = await page.evaluate(async (i) => (await (await fetch(`/api/events/${encodeURIComponent(i)}`)).json()).data, id);
  const [lon, lat] = ev.geometry.coordinates as number[];
  // After the flight the URL camera is centred on the event (allowing for the view offset and rounding).
  await expect
    .poll(async () => {
      const cam = new URL(page.url()).searchParams.get('cam')?.split(',').map(Number);
      if (!cam) return 999;
      const dLon = Math.abs(((cam[0] - lon + 540) % 360) - 180);
      return Math.max(dLon, Math.abs(cam[1] - lat));
    }, { timeout: 15_000 })
    .toBeLessThan(3);
});

test('a camera across the dateline loads without wrapping errors', async ({ page }) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('/monitor?layers=earthquakes&w=24h&cam=179.900,-17.000,6000000');
  await waitLive(page);
  await page.waitForTimeout(3000);
  const cam = new URL(page.url()).searchParams.get('cam')!.split(',').map(Number);
  expect(Math.abs(cam[0]) <= 180).toBe(true);
  expect(Math.abs(Math.abs(cam[0]) - 179.9)).toBeLessThan(1);
  expect(errs).toEqual([]);
});
