import { expect, test } from '@playwright/test';

// Phase 8 security: every page ships a strict per-page CSP (hashed inline scripts) and the standard headers,
// and real use of each page (globe, workers, GIBS tiles, charts) triggers no CSP violation.

// The CSP and page headers come from Cloudflare `_headers` (static assets), so they only exist on the Worker build:
// run against wrangler dev or production (E2E_BASE_URL). `next start` serves pages without them.
test.skip(!process.env.E2E_BASE_URL, 'security headers are served by the Cloudflare Worker build; set E2E_BASE_URL');

const PAGES: Array<[string, number]> = [
  ['/', 9000],
  ['/monitor?layers=earthquakes,wildfires,weather&w=24h', 14000],
  ['/observe', 10000],
  ['/satellites', 9000],
  ['/analytics?region=ph', 7000],
  ['/philippines', 7000],
  ['/about', 2000],
];

for (const [path, settle] of PAGES) {
  test(`CSP and security headers: ${path}`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __csp: string[] };
      w.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
    });
    const consoleCsp: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to (load|execute|connect|create|apply)|globe init failed/i.test(m.text())) consoleCsp.push(m.text());
    });
    page.on('pageerror', (e) => {
      if (/Content Security Policy/i.test(e.message)) consoleCsp.push(e.message);
    });
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    const h = res!.headers();
    const csp = h['content-security-policy'] ?? '';
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval' https:\/\/static\.cloudflareinsights\.com( 'sha256-[A-Za-z0-9+/=]+')+;/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');

    await page.waitForTimeout(settle);
    if (path.startsWith('/monitor')) {
      // exercise the event list → inspector path too
      const first = page.locator('.evlist-ul button.ev').first();
      if (await first.isVisible().catch(() => false)) await first.click();
      await page.waitForTimeout(1500);
    }
    // Globe pages must actually render the globe (a CSP block shows up as the fallback, not as a crash).
    if (/^\/($|\?|monitor|observe|satellites)/.test(path)) await expect(page.locator('canvas').first()).toBeVisible();
    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(violations, violations.join('\n')).toEqual([]);
    expect(consoleCsp, consoleCsp.join('\n')).toEqual([]);
  });
}

test('Worker-served API responses send nosniff and frame protection', async ({ request }) => {
  const r = await request.get('/api/events?category=volcanoes&limit=1');
  expect(r.ok()).toBe(true);
  const h = r.headers();
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['content-type']).toContain('application/json');
});
