import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGERY, PRESETS, imageryById, isAvailable, latestOf, earliestOf, nearestAvailable, parseDomains, tileUrl } from '@/lib/imageryCatalog';

const dir = join(__dirname, '..', '..', 'data', 'fixtures', 'gibs', 'domains');
const dom = (id: string) => parseDomains(readFileSync(join(dir, `2026-12-12_${id}.xml`), 'utf8'));

describe('GIBS time domains (fixtures 2026-12-12)', () => {
  it.each(IMAGERY.map((l) => [l.id]))('%s parses into ordered intervals', (id) => {
    const iv = dom(id);
    expect(iv.length).toBeGreaterThan(0);
    for (const i of iv) expect(i.start <= i.end).toBe(true);
  });

  it('respects gaps: NOAA-20 true colour has no imagery between its periods', () => {
    const iv = dom('VIIRS_NOAA20_CorrectedReflectance_TrueColor');
    expect(iv[0]).toEqual({ start: '2018-01-05', end: '2018-02-21', period: 'P1D' });
    expect(isAvailable(iv, '2018-01-05')).toBe(true);
    expect(isAvailable(iv, '2018-02-22')).toBe(false); // gap between first two periods
    expect(isAvailable(iv, '2017-12-31')).toBe(false); // before mission data
    expect(isAvailable(iv, '2026-12-12')).toBe(true);
    expect(isAvailable(iv, '2026-12-13')).toBe(false); // future
    expect(nearestAvailable(iv, '2018-02-22')).toBe('2018-02-21');
  });

  it('annual layers only have their exact dates', () => {
    const iv = dom('VIIRS_Black_Marble');
    expect(iv.map((i) => i.start)).toEqual(['2012-01-01', '2016-01-01']);
    expect(isAvailable(iv, '2016-01-01')).toBe(true);
    expect(isAvailable(iv, '2014-01-01')).toBe(false);
    expect(nearestAvailable(iv, '2015-06-01')).toBe('2016-01-01');
    expect(earliestOf(iv)).toBe('2012-01-01');
    expect(latestOf(iv)).toBe('2016-01-01');
  });

  it('every preset date exists in its layer domain (verified visually from tiles on 2026-12-12)', () => {
    for (const p of PRESETS) for (const s of [p.left, p.right]) expect(isAvailable(dom(s.layer), s.date), `${p.id} ${s.layer} ${s.date}`).toBe(true);
  });

  it('builds WMTS REST tile URLs with the layer’s own matrix set and format', () => {
    expect(tileUrl(imageryById.VIIRS_Black_Marble, '2016-01-01')).toBe('https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png');
    expect(tileUrl(imageryById.MODIS_Aqua_CorrectedReflectance_Bands721, '2022-08-31')).toContain('/default/2022-08-31/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg');
  });

  it('malformed documents yield no dates rather than invented ones', () => {
    expect(parseDomains('<x/>')).toEqual([]);
    expect(nearestAvailable([], '2020-01-01')).toBeNull();
  });
});
