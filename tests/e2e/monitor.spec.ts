import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const SHOTS = '../../docs/screenshots/phase-1-2';
mkdirSync(SHOTS, { recursive: true });
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;

function collectErrors(page: Page) {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text());
  });
  return errs;
}

async function openList(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: 'Expand panel' }).click();
}

test('loads live data with no hydration or runtime errors', async ({ page }, info) => {
  const errs = collectErrors(page);
  await page.goto('/monitor');
  await expect(page.getByRole('heading', { name: 'Global monitor' })).toBeVisible();
  await expect(page.locator('.tag.live, .tag.warn')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.globe-host canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: /Earthquakes/ })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(isMobile(page) ? 8000 : 12000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-monitor.png` });
  expect(errs.filter((e) => /hydrat/i.test(e))).toEqual([]);
  expect(errs).toEqual([]);
});

test('selecting an event fills the inspector, links the source and updates the URL', async ({ page }, info) => {
  const errs = collectErrors(page);
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await openList(page);
  const first = page.locator('.evlist-ul .ev').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await first.click();
  const details = page.getByRole('region', { name: 'Event details' });
  await expect(details.getByText('Magnitude')).toBeVisible();
  await expect(details.getByText('Depth')).toBeVisible();
  await expect(page.getByRole('link', { name: /USGS event page/ })).toHaveAttribute('href', /earthquake\.usgs\.gov\/earthquakes\/eventpage\//);
  await expect(page.getByRole('region', { name: 'Observation time' })).toContainText('UTC');
  await expect.poll(() => page.url()).toContain('sel=usgs:');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-selected.png` });
  expect(errs).toEqual([]);
});

test('EONET event shows grouped observation history from /api/events/{id}', async ({ page }) => {
  const errs = collectErrors(page);
  await page.goto('/monitor?layers=volcanoes&w=7d');
  await openList(page);
  const first = page.locator('.evlist-ul .ev').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  const detail = page.waitForResponse((r) => r.url().includes('/api/events/eonet'));
  await first.click();
  expect((await detail).status()).toBe(200);
  await expect(page.getByRole('region', { name: 'Event details' }).getByText('Observations')).toBeVisible();
  expect(errs).toEqual([]);
});

test('layer toggles and magnitude filter change what is shown', async ({ page }) => {
  test.skip(isMobile(page), 'rail is a drawer on mobile; covered by the drawer test');
  await page.goto('/monitor?layers=earthquakes&w=7d');
  const count = page.locator('.evlist-head .num');
  await expect(count).not.toHaveText('0', { timeout: 30_000 });
  const before = Number((await count.textContent())!.replace(/,/g, ''));
  await page.locator('#mag-h + input[type=range]').fill('4.5');
  await expect.poll(async () => Number((await count.textContent())!.replace(/,/g, ''))).toBeLessThan(before);
  await expect.poll(() => page.url()).toContain('minmag=4.5');
  await page.getByRole('button', { name: /^Volcanoes/ }).click();
  await expect(page.getByRole('button', { name: /^Volcanoes/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.url()).toContain('volcanoes');
  // unavailable layers are honest, never toggled on
  await page.getByRole('button', { name: /^Climate/ }).click();
  await expect(page.getByRole('region', { name: 'Selected layer' })).toContainText('Not a globe layer');
});

test('time window switch refetches with a new range; playback runs and returns to live', async ({ page }) => {
  await page.goto('/monitor?layers=earthquakes&w=7d');
  await expect(page.locator('.tl-now')).toHaveText('LIVE', { timeout: 30_000 });
  const req = page.waitForRequest((r) => r.url().includes('/api/events') && r.url().includes('earthquakes'));
  await page.getByRole('radio', { name: '24H' }).click();
  const from = new URL((await req).url()).searchParams.get('from')!;
  expect(Date.now() - Date.parse(from)).toBeLessThan(86_400_000 + 120_000);
  await page.getByRole('button', { name: /Play events/ }).click();
  await expect(page.locator('.tl-now')).not.toHaveText('LIVE');
  await expect(page.locator('.tl-now')).toHaveText('LIVE', { timeout: 25_000 });
});

test('a shared URL restores the view', async ({ page }) => {
  await page.goto('/monitor?layers=earthquakes,volcanoes&w=24h&minmag=2.5');
  await expect(page.getByRole('radio', { name: '24H' })).toHaveAttribute('aria-checked', 'true');
  if (!isMobile(page)) {
    await expect(page.getByRole('button', { name: /^Volcanoes/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#mag-h .val')).toHaveText('M2.5+');
  }
});

test('feed outage → explicit unavailable state, no fake data', async ({ page }) => {
  await page.route('**/api/events?*', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'upstream failure', message: 'USGS responded 503' }) }));
  await page.goto('/monitor?layers=earthquakes');
  await expect(page.locator('.tag.bad')).toHaveText(/Feeds unavailable/, { timeout: 30_000 });
  await openList(page);
  await expect(page.getByText('No events match')).toBeVisible();
});

test('stale payload is labelled as stale/degraded', async ({ page }) => {
  await page.route('**/api/events?*', async (r) => {
    const res = await r.fetch();
    const body = await res.json();
    body.stale = true;
    body.providers = body.providers.map((p: Record<string, unknown>) => ({ ...p, ok: false, stale: true, error: 'USGS responded 429' }));
    body.warnings.push({ provider: 'usgs', code: 'stale', message: 'USGS responded 429' });
    await r.fulfill({ response: res, json: body });
  });
  await page.goto('/monitor?layers=earthquakes');
  await expect(page.locator('.tag.warn')).toContainText('Degraded', { timeout: 30_000 });
  await expect(page.locator('.note.warn').first()).toContainText('429');
});

test('no WebGL → globe fallback message while list keeps working', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    // @ts-expect-error test override
    HTMLCanvasElement.prototype.getContext = function (t: string, ...a: unknown[]) {
      return /webgl/.test(t) ? null : orig.call(this, t as '2d', ...(a as []));
    };
  });
  await page.goto('/monitor?layers=earthquakes&w=24h');
  await expect(page.getByText(/WebGL is not available/)).toBeVisible({ timeout: 30_000 });
  await openList(page);
  await expect(page.locator('.evlist-ul .ev').first()).toBeVisible({ timeout: 30_000 });
});

test('keyboard: layers are reachable and toggle with Enter, focus is visible', async ({ page }) => {
  test.skip(isMobile(page), 'desktop keyboard path');
  await page.goto('/monitor?layers=earthquakes');
  const wild = page.getByRole('button', { name: /^Wildfires/ });
  await wild.focus();
  await expect(wild).toBeFocused();
  const outline = await wild.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(wild).toHaveAttribute('aria-pressed', 'true');
});

test('mobile: layer drawer and bottom sheet', async ({ page }, info) => {
  test.skip(!isMobile(page), 'mobile only');
  await page.goto('/monitor?layers=earthquakes');
  await page.getByRole('button', { name: 'Layers', exact: true }).click();
  await expect(page.locator('#rail')).toBeInViewport();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-drawer.png` });
  await page.getByRole('button', { name: 'Close layers' }).click();
  await page.getByRole('button', { name: 'Expand panel' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-sheet.png` });
  // Everything in the half sheet must be reachable by scrolling inside it (regression: translated sheet hid its lower half).
  const last = page.locator('.evlist-ul .ev').last();
  await expect(last).toBeAttached({ timeout: 30_000 });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
});

test('secondary routes render (no 404)', async ({ page }) => {
  for (const [path, h] of [['/analytics', 'Event counts'], ['/philippines', 'Inside the PAR']] as const) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: h })).toBeVisible();
  }
  const obs = await page.goto('/observe');
  expect(obs?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Observation lab' })).toBeVisible();
  const sats = await page.goto('/satellites');
  expect(sats?.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Satellite orbital tracker' })).toBeVisible();
  const about = await page.goto('/about');
  expect(about?.status()).toBe(200);
  await expect(page.getByText('not an official emergency warning system')).toBeVisible();
});
