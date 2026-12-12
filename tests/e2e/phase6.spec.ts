import { expect, test, type Page } from '@playwright/test';

/** Records the CSV the page hands to the browser (file name + text). Emulated mobile Chromium does not
 *  emit Playwright download events for blob links, so phone-size runs read the file this way. */
async function captureCsv(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __csv?: { name: string; blob?: Blob } };
    const orig = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      w.__csv = { name: '', blob: b as Blob };
      return orig(b);
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      if (this.download && w.__csv) w.__csv.name = this.download;
      return click.call(this);
    };
  });
}
async function readCsv(page: Page) {
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { __csv?: { name: string } }).__csv?.name)).toBe(true);
  return page.evaluate(async () => {
    const c = (window as unknown as { __csv: { name: string; blob: Blob } }).__csv;
    return { name: c.name, text: await c.blob.text() };
  });
}

// Phase 6: Philippines preset, Analytics, ERA5 climate anomalies.

test('Philippines: PAR definition, PhST clock, live tiles, climate, official links, not-affiliated note', async ({ page }) => {
  await page.goto('/philippines');
  await expect(page.getByText(/5°N 115°E, 15°N 115°E, 21°N 120°E, 25°N 120°E, 25°N 135°E and 5°N 135°E/)).toBeVisible();
  await expect(page.getByText('TERRA is not affiliated with PHIVOLCS, PAGASA, DOST or GeoRiskPH')).toBeVisible();
  await expect(page.getByLabel('Current time')).toContainText('PhST (UTC+8)');
  // Clock shows Manila time, which is UTC+8
  const txt = (await page.getByLabel('Current time').textContent())!;
  const [ph, utc] = [txt.match(/(\d\d):(\d\d):\d\d PhST/)!, txt.match(/(\d\d):(\d\d):\d\d UTC/)!];
  expect(((Number(ph[1]) - Number(utc[1]) + 24) % 24)).toBe(8);
  // Live tiles resolve to numbers or an explicit unavailable message, never stay blank
  const quakeTile = page.locator('.tile').filter({ hasText: 'Earthquakes' }).first();
  await expect(quakeTile.locator('.tile-n')).toHaveText(/^\d+$/, { timeout: 30_000 });
  await expect(page.locator('.tile').filter({ hasText: 'Tropical cyclones in the PAR' }).locator('.fine')).not.toHaveText('Loading…', { timeout: 30_000 });
  // Climate: trend tile + 8 city rows + caveat
  await expect(page.locator('.tile').filter({ hasText: 'Temperature trend' })).toContainText('/decade');
  await expect(page.getByRole('table', { name: /eight Philippine cities/ }).locator('tbody tr')).toHaveCount(8);
  await expect(page.getByText('Reanalysis, not station observations.', { exact: false })).toBeVisible();
  // Official links open the agencies' own sites
  for (const [name, host] of [['PHIVOLCS', 'phivolcs.dost.gov.ph'], ['PAGASA', 'pagasa.dost.gov.ph'], ['HazardHunterPH', 'hazardhunter.georisk.gov.ph']]) {
    const a = page.getByRole('link', { name, exact: true });
    await expect(a).toHaveAttribute('href', new RegExp(host.replaceAll('.', '\\.')));
    await expect(a).toHaveAttribute('target', '_blank');
  }
});

test('Philippines: earthquake CSV download contains PhST and UTC columns', async ({ page }) => {
  await captureCsv(page);
  await page.goto('/philippines');
  const btn = page.getByRole('button', { name: 'Download CSV' });
  await expect(page.locator('.tile').filter({ hasText: 'Earthquakes' }).first().locator('.tile-n')).toHaveText(/^\d+$/, { timeout: 30_000 });
  if (await btn.isDisabled()) {
    await expect(page.getByText('No earthquakes inside the PAR in this window.')).toBeVisible();
    return;
  }
  await btn.click();
  const { name, text: body } = await readCsv(page);
  expect(name).toMatch(/^terra-ph-par-earthquakes-7d-\d{4}-\d\d-\d\d\.csv$/);
  expect(body.split('\r\n')[0]).toBe('time_utc,time_phst,magnitude,mag_type,depth_km,longitude,latitude,place,status,source_url');
  expect(body).toMatch(/PhST/);
});

test('regional monitor preset: PAR outline note, local times, every listed event inside the PAR, clearable', async ({ page }) => {
  await page.goto('/monitor?region=ph&layers=earthquakes,volcanoes&w=30d');
  await expect(page.getByText('Philippine Area of Responsibility (PAR)')).toBeVisible();
  await expect.poll(() => page.url()).toContain('region=ph');
  // Independent check of the filter: count API events whose anchor lies in the PAR polygon (ray casting written here, not imported).
  const inside = await page.evaluate(async () => {
    const ring = [[115, 5], [115, 15], [120, 21], [120, 25], [135, 25], [135, 5], [115, 5]];
    const pip = ([x, y]: number[]) => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const from = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 30 * 864e5).toISOString().slice(0, 19) + 'Z';
    const r = await fetch(`/api/events?category=earthquakes,volcanoes&bbox=115,5,135,25&limit=10000&from=${from}`);
    const data = (await r.json()).data as Array<{ geometry: { type: string; coordinates: number[] | number[][] } }>;
    return data.filter((e) => pip(e.geometry.type === 'Point' ? (e.geometry.coordinates as number[]) : (e.geometry.coordinates as number[][]).at(-1)!)).length;
  });
  // Both feeds load independently, so wait until the list settles on the independent count (±2: a quake may arrive between fetches).
  await expect.poll(async () => Math.abs(Number((await page.locator('#ev-h .num').textContent())!.replace(/,/g, '')) - inside), { timeout: 45_000 }).toBeLessThanOrEqual(2);
  const count = Number((await page.locator('#ev-h .num').textContent())!.replace(/,/g, ''));
  const sub = page.locator('.ev-sub').first();
  if (count > 0) await expect(sub).toContainText('PhST');
  await page.getByRole('button', { name: 'Show whole globe' }).click();
  await expect.poll(() => page.url()).not.toContain('region=ph');
});

test('Analytics: region filter in URL, chart readout by keyboard, data tables, climate charts', async ({ page }) => {
  await captureCsv(page);
  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Event counts' })).toBeVisible();
  await page.getByRole('radio', { name: 'Philippines (PAR)' }).click();
  await expect.poll(() => page.url()).toContain('region=ph');
  const chart = page.getByRole('img', { name: /Earthquakes per day, Philippine Area of Responsibility/ });
  await expect(chart).toBeVisible({ timeout: 30_000 });
  await chart.focus();
  await page.keyboard.press('End');
  await expect(page.locator('.bars-ro').first()).toContainText(/\d{2}-\d{2}: \d+ · partial \(in progress\)/);
  await page.getByText('Earthquakes per day as a table').click();
  await expect(page.locator('details.data-table').first().locator('tbody tr').first()).toBeVisible();
  // Climate
  await expect(page.getByRole('img', { name: /Annual mean 2 m temperature anomaly/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /last 36 months/ })).toBeVisible();
  await expect(page.getByRole('img', { name: /percentage of the 1991–2020 normal/ })).toBeVisible();
  await page.getByRole('button', { name: 'Download monthly CSV' }).click();
  const csv = await readCsv(page);
  expect(csv.name).toBe('terra-era5-philippine-region-monthly.csv');
  expect(csv.text.split('\r\n')[0]).toBe('month,t_mean_c,t_clim_1991_2020_c,t_anomaly_c,precip_mm,precip_clim_mm,precip_anomaly_mm,precip_pct_of_normal');
  expect(csv.text.split('\r\n').filter(Boolean).length).toBeGreaterThan(400);
  // A shared link restores the filters
  await page.goto('/analytics?region=ph&w=30d');
  await expect(page.getByRole('radio', { name: 'Philippines (PAR)' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radio', { name: '30D' })).toHaveAttribute('aria-checked', 'true');
});

test('missing data is explicit: climate file and event feed failures', async ({ page }) => {
  await page.route('**/data/climate/ph.json', (r) => r.fulfill({ status: 404, body: 'nope' }));
  await page.route('**/api/events**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'upstream failure', message: 'test outage' }) }));
  await page.goto('/philippines');
  await expect(page.getByText(/Event feeds unavailable/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Climate data could not be loaded/)).toBeVisible();
  await expect(page.locator('.tile').filter({ hasText: 'Earthquakes' }).first().locator('.tile-n')).toHaveText('—');
  await page.goto('/analytics');
  await expect(page.getByText(/Earthquake feed unavailable/)).toBeVisible({ timeout: 30_000 });
});
