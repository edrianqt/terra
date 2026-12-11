import { expect, test } from '@playwright/test';

test.describe('API contract (live upstreams)', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'desktop-1440', 'run once'));
  test('GET /api/events returns the §08 envelope', async ({ request }) => {
    const r = await request.get('/api/events?category=earthquakes&limit=5');
    expect(r.status()).toBe(200);
    const b = await r.json();
    for (const k of ['data', 'fetchedAt', 'sourceUpdatedAt', 'stale', 'nextCursor', 'warnings']) expect(b).toHaveProperty(k);
    expect(b.data.length).toBeLessThanOrEqual(5);
    expect(r.headers()['cache-control']).toContain('s-maxage=60');
  });
  test('bounded and validated queries', async ({ request }) => {
    expect((await request.get('/api/events?bbox=0,0,1')).status()).toBe(400);
    expect((await request.get('/api/events?limit=100000')).status()).toBe(400);
    expect((await request.get('/api/events?category=unicorns')).status()).toBe(400);
  });
  test('GET /api/events/{id}: 404 for unknown, 400 for oversized', async ({ request }) => {
    expect((await request.get('/api/events/usgs:zz00000000')).status()).toBe(404);
    expect((await request.get(`/api/events/${'x'.repeat(120)}`)).status()).toBe(400);
  });
});
