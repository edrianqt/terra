import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Phase 8 accessibility: automated WCAG 2.2 AA scan (axe-core) of every page at 1440/768/390, after data loads.
// Automated checks cover roughly a third of WCAG; keyboard, focus and screen-reader behaviour have their own tests.

const PAGES: Array<[string, number]> = [
  ['/', 8000],
  ['/monitor?layers=earthquakes,wildfires&w=24h', 10000],
  ['/observe', 8000],
  ['/satellites', 8000],
  ['/analytics?region=ph', 6000],
  ['/philippines', 6000],
  ['/about', 1000],
];

for (const [path, settle] of PAGES) {
  test(`WCAG 2.2 AA (axe): ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForTimeout(settle);
    const r = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .exclude('.cesium-widget canvas') // the WebGL canvas itself has no DOM content to audit
      .analyze();
    const summary = r.violations.map((v) => `${v.id} (${v.impact}) ×${v.nodes.length}: ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n    ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
}

// WCAG 2.2 2.4.11 Focus Not Obscured (Minimum): no keyboard-focused control may be entirely hidden by sticky bars,
// the bottom sheet, the timeline or overlays.
for (const path of ['/monitor?layers=earthquakes&w=24h', '/observe', '/philippines', '/analytics']) {
  test(`focus is never fully obscured while tabbing: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForTimeout(6000);
    const hidden: string[] = [];
    let last = '';
    for (let i = 0; i < 70; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const b = el.getBoundingClientRect();
        const name = `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}[${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}]`;
        if (b.width === 0 && b.height === 0) return { name, visible: true }; // e.g. sr-only skip targets are handled by the browser
        const pts = [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]].map(([fx, fy]) => [b.left + b.width * fx, b.top + b.height * fy]);
        const visible = pts.some(([x, y]) => {
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
          const hit = document.elementFromPoint(x, y);
          return !!hit && (hit === el || el.contains(hit) || hit.contains(el));
        });
        return { name, visible };
      });
      if (!r) continue;
      if (r.name === last) break; // focus wrapped or stuck
      last = r.name;
      if (!r.visible) hidden.push(r.name);
    }
    expect(hidden, hidden.join('\n')).toEqual([]);
  });
}

// WCAG 2.5.7 Dragging Movements: what can be dragged can also be done with single clicks.
test('globe can be panned with buttons (no dragging needed)', async ({ page }) => {
  await page.goto('/monitor?layers=earthquakes&w=24h&cam=120.000,10.000,8000000');
  await expect(page.getByRole('button', { name: 'Pan north' })).toBeVisible({ timeout: 30_000 });
  const lat = () => Number(new URL(page.url()).searchParams.get('cam')?.split(',')[1]);
  const before = lat();
  await page.getByRole('button', { name: 'Pan north' }).click();
  await page.getByRole('button', { name: 'Pan north' }).click();
  await expect.poll(lat, { timeout: 10_000 }).toBeGreaterThan(before + 2);
});

test('observe divider moves with a single click on its slider', async ({ page }) => {
  await page.goto('/observe');
  const slider = page.getByRole('slider', { name: /Comparison divider/ });
  await expect(slider).toBeVisible({ timeout: 30_000 });
  const box = (await slider.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
  await expect.poll(async () => Number(await slider.inputValue())).toBeLessThan(35);
  await page.getByRole('button', { name: 'Pan east' }).click(); // the observe globe has the same camera buttons
});
