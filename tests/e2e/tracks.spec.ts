import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SHOTS = '../../docs/screenshots/phase-4';
const fx = join(__dirname, '..', '..', 'data', 'fixtures', 'celestrak');
const isMobile = (p: Page) => (p.viewportSize()?.width ?? 1440) < 900;
async function openSheet(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: 'Expand panel' }).click();
}

/**
 * The satellite UI tests serve /api/satellites from the dated CelesTrak fixtures (2026-12-11) so that they are
 * deterministic and do not re-download CelesTrak (its policy blocks repeat downloads). The live route is
 * checked separately in "satellites API (live)". Epochs can be shifted to exercise the stale-elements state.
 */
async function mockSatellites(page: Page, epochShiftDays = 0) {
  const data = (['stations', 'weather', 'resource'] as const).flatMap((g) =>
    (JSON.parse(readFileSync(join(fx, `2026-12-11_${g}_gp.json`), 'utf8')) as Array<Record<string, unknown>>).map((r) => ({ ...r, GROUP: g })),
  );
  const shifted = data.map((r) => {
    const ep = new Date(Date.parse(String(r.EPOCH) + 'Z') + (Date.now() - Date.parse('2026-12-11T12:00:00Z')) - epochShiftDays * 86_400_000);
    return { ...r, EPOCH: ep.toISOString().slice(0, 23) };
  });
  const seen = new Set();
  const uniq = shifted.filter((r) => (seen.has(r.NORAD_CAT_ID) ? false : (seen.add(r.NORAD_CAT_ID), true)));
  await page.route('**/api/satellites', (r) =>
    r.fulfill({ json: { data: uniq, groups: ['stations', 'weather', 'resource'].map((g) => ({ group: g, ok: true, count: 1, fetchedAt: new Date().toISOString(), sourceUpdatedAt: null, stale: false, error: null })), source: 'fixture', fetchedAt: new Date().toISOString() } }),
  );
}

test('satellite tracker: select ISS → calculated position, epoch and age, orbit, URL', async ({ page }, info) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await mockSatellites(page);
  await page.goto('/satellites');
  await expect(page.getByRole('heading', { name: 'Satellite orbital tracker' })).toBeVisible();
  await openSheet(page);
  const iss = page.getByRole('button', { name: /ISS \(ZARYA\)/ });
  await expect(iss).toBeVisible({ timeout: 30_000 });
  await iss.click();
  const pos = page.getByRole('region', { name: 'Calculated position' });
  await expect(pos.getByText('Altitude')).toBeVisible();
  await expect(pos.getByText(/not live telemetry/)).toBeVisible();
  const els = page.getByRole('region', { name: 'Orbital elements' });
  await expect(els.getByText('Epoch')).toBeVisible();
  await expect(els.getByText(/h ago|min ago/)).toBeVisible();
  await expect.poll(() => page.url()).toContain('sel=sat:25544');
  const alt1 = await pos.locator('dd').nth(2).textContent();
  const sub1 = await pos.locator('dd').nth(1).textContent();
  await page.waitForTimeout(2500);
  expect(await pos.locator('dd').nth(1).textContent()).not.toBe(sub1); // position moves each second
  expect(Number(alt1!.replace(/[^\d.]/g, ''))).toBeGreaterThan(380);
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-iss.png` });
  expect(errs).toEqual([]);
});

test('old orbital elements are flagged as stale', async ({ page }) => {
  await mockSatellites(page, 5);
  await page.goto('/satellites?sel=sat:25544');
  await expect(page.getByText(/older than 3 days, accuracy reduced/)).toBeVisible({ timeout: 30_000 });
});

test('CelesTrak outage → explicit unavailable state, no positions', async ({ page }) => {
  await page.route('**/api/satellites', (r) => r.fulfill({ status: 503, json: { data: [], groups: [{ group: 'stations', ok: false, count: 0, fetchedAt: null, sourceUpdatedAt: null, stale: true, error: 'CelesTrak responded 403' }] } }));
  await page.goto('/satellites');
  await openSheet(page);
  await expect(page.getByText(/CelesTrak unavailable: .*403.*No positions are shown/)).toBeVisible({ timeout: 30_000 });
});

test('cyclone tracks (live IBTrACS): list, selection, best-track wording, NHC status', async ({ page }, info) => {
  await page.goto('/monitor?layers=cyclones&w=7d');
  await openSheet(page);
  const list = page.getByRole('region', { name: /Cyclone tracks/ });
  const first = list.getByRole('button').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await first.click();
  const fix = page.getByRole('region', { name: 'Latest best-track fix' });
  await expect(fix.getByText('Max wind')).toBeVisible();
  await expect(page.getByText(/Provisional best track: past positions only, no forecast/)).toBeVisible();
  await expect.poll(() => page.url()).toContain('sel=trk:');
  await expect(page.getByText(/^NHC \(Atlantic, E\/C Pacific\):/)).toBeVisible();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${SHOTS}/${info.project.name}-cyclones.png` });
});

test('satellites API (live) answers with the documented envelope', async ({ request }, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'once');
  const r = await request.get('/api/satellites');
  expect([200, 503]).toContain(r.status());
  const b = await r.json();
  expect(Array.isArray(b.data)).toBe(true);
  expect(b.groups.map((g: { group: string }) => g.group)).toEqual(['stations', 'weather', 'resource']);
  if (r.status() === 200) expect(b.data.some((s: { NORAD_CAT_ID: number }) => s.NORAD_CAT_ID === 25544)).toBe(true);
});
