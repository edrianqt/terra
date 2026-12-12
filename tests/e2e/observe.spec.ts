import { expect, test, type Page } from '@playwright/test';

const SHOTS = '../../docs/screenshots/phase-5';
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;
const B = 'MODIS_Aqua_CorrectedReflectance_Bands721';

/** GIBS tile requests, grouped by the date segment in the WMTS REST path. */
function tileLog(page: Page) {
  const dates: string[] = [];
  page.on('request', (r) => {
    const m = r.url().match(/gibs\.earthdata\.nasa\.gov\/wmts\/epsg3857\/best\/([^/]+)\/default\/(\d{4}-\d\d-\d\d)\//);
    if (m) dates.push(`${m[1]}@${m[2]}`);
  });
  return dates;
}
async function openControls(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: 'Compare', exact: true }).click();
}

test('preset loads both dated layers side by side, with labels and attribution', async ({ page }, info) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const tiles = tileLog(page);
  await page.goto('/observe');
  await expect(page.getByRole('heading', { name: 'Observation lab' })).toBeVisible();
  await openControls(page);
  await page.getByRole('button', { name: /Kangaroo Island/ }).click();
  await expect(page.locator('.obs-label.left')).toContainText('2019-12-14');
  await expect(page.locator('.obs-label.right')).toContainText('2020-01-12');
  await expect.poll(() => tiles.includes(`${B}@2019-12-14`) && tiles.includes(`${B}@2020-01-12`), { timeout: 30_000 }).toBe(true);
  if (!isMobile(page)) await expect(page.getByText(/Imagery: NASA Global Imagery Browse Services \(GIBS\)/)).toBeVisible();
  await expect.poll(() => page.url()).toContain('ld=2019-12-14');
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-kangaroo.png` });
  expect(errs).toEqual([]);
});

test('changing a date loads that date; scrubbing only fetches the final date (superseded dates skipped)', async ({ page }) => {
  test.skip(isMobile(page), 'controls in drawer; covered on desktop/tablet');
  const tiles = tileLog(page);
  await page.goto(`/observe?l=${B}&ld=2022-08-04&r=${B}&rd=2022-08-20`);
  await expect.poll(() => tiles.some((t) => t.endsWith('2022-08-20')), { timeout: 30_000 }).toBe(true);
  const next = page.getByRole('button', { name: 'After: next available date' });
  // Fast scrub (three steps within the debounce window): intermediate days are never requested.
  await next.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator('.obs-label.right')).toContainText('2022-08-23');
  await expect.poll(() => tiles.some((t) => t.endsWith('2022-08-23')), { timeout: 30_000 }).toBe(true);
  await page.waitForTimeout(1500);
  expect(tiles.filter((t) => t.endsWith('2022-08-21') || t.endsWith('2022-08-22'))).toEqual([]);
  // Once a date is superseded, its outstanding tile requests are dropped: the count stops growing.
  await next.click();
  await expect(page.locator('.obs-label.right')).toContainText('2022-08-24');
  await page.waitForTimeout(800);
  const n23 = tiles.filter((t) => t.endsWith('2022-08-23')).length;
  await page.waitForTimeout(3000);
  expect(tiles.filter((t) => t.endsWith('2022-08-23')).length).toBe(n23);
});

test('a date without imagery is shown as unavailable and never requested', async ({ page }) => {
  const tiles = tileLog(page);
  await page.goto('/observe?l=VIIRS_NOAA20_CorrectedReflectance_TrueColor&ld=2018-02-22&r=VIIRS_Black_Marble&rd=2014-01-01');
  await expect(page.locator('.obs-label.left')).toContainText('no imagery', { timeout: 30_000 });
  await expect(page.locator('.obs-label.right')).toContainText('no imagery');
  await openControls(page);
  await expect(page.getByText(/No imagery for 2018-02-22 in this layer\. Nearest available: 2018-02-21\./)).toBeVisible();
  await expect(page.getByText(/No imagery for 2014-01-01 in this layer\. Nearest available: 2016-01-01\./)).toBeVisible();
  await page.waitForTimeout(3000);
  expect(tiles.filter((t) => t.endsWith('2018-02-22') || t.endsWith('2014-01-01'))).toEqual([]);
  await page.getByRole('button', { name: 'Use 2018-02-21' }).click();
  await expect(page.locator('.obs-label.left')).not.toContainText('no imagery');
});

test('divider is keyboard-operable and its position is shareable', async ({ page }) => {
  test.skip(isMobile(page), 'desktop keyboard path');
  await page.goto(`/observe?l=${B}&ld=2022-08-04&r=${B}&rd=2022-08-31&split=0.5`);
  const range = page.getByRole('slider', { name: /Comparison divider/ });
  await range.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.url()).toContain('split=0.480');
  const left = await page.locator('.obs-divider').evaluate((el) => (el as HTMLElement).style.left);
  expect(left).toBe('48%');
});

test('date availability outage is stated, not guessed', async ({ page }) => {
  await page.route('**/api/imagery/domains*', (r) => r.fulfill({ status: 503, json: { error: 'GIBS unavailable', message: 'GIBS responded 503' } }));
  await page.goto('/observe');
  await openControls(page);
  await expect(page.getByText(/Date availability unknown: GIBS responded 503/).first()).toBeVisible({ timeout: 30_000 });
});
