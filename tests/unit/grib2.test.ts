import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeGrib2 } from '@/lib/server/grib2';

const dir = join(__dirname, '..', '..', 'data', 'fixtures', 'nomads');
const files = ['2026-12-11_gfs_00z_f000_10m_uv_1p00.grib2', '2026-12-11_gfs_00z_f006_uv10m_t2m_1p00.grib2'];
const NAMES: Record<string, [number, number]> = { '10u': [2, 2], '10v': [2, 3], '2t': [0, 0] };

describe.each(files)('GRIB2 decoder vs ECMWF eccodes — %s', (file) => {
  const ref = JSON.parse(readFileSync(join(dir, file + '.eccodes.json'), 'utf8'));
  const msgs = decodeGrib2(readFileSync(join(dir, file)));

  it('decodes the same messages and metadata', () => {
    expect(msgs).toHaveLength(ref.messages.length);
    msgs.forEach((m, i) => {
      const r = ref.messages[i];
      expect([m.category, m.number]).toEqual(NAMES[r.shortName]);
      expect(m.surfaceValue).toBe(r.level);
      expect(m.forecastHours).toBe(r.forecastTime);
      expect(m.refTime).toBe(`${String(r.dataDate).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')}T${String(r.dataTime).padStart(4, '0').replace(/(\d\d)(\d\d)/, '$1:$2')}:00Z`);
      expect([m.ni, m.nj, m.lat1, m.lon1]).toEqual([r.Ni, r.Nj, r.lat1, r.lon1]);
      expect(m.template).toBe(3);
    });
  });

  it('every value matches eccodes (sampled every 997th point + last) within float precision', () => {
    msgs.forEach((m, i) => {
      const r = ref.messages[i];
      for (const [idx, v] of Object.entries(r.samples)) expect(m.values[Number(idx)]).toBeCloseTo(v as number, 6);
    });
  });

  it('field min / max / mean match eccodes', () => {
    msgs.forEach((m, i) => {
      const r = ref.messages[i];
      let min = Infinity, max = -Infinity, sum = 0;
      for (const v of m.values) { min = Math.min(min, v); max = Math.max(max, v); sum += v; }
      expect(min).toBeCloseTo(r.min, 6);
      expect(max).toBeCloseTo(r.max, 6);
      expect(sum / m.values.length).toBeCloseTo(r.mean, 6);
    });
  });
});

describe('GRIB2 decoder guards', () => {
  it('rejects non-GRIB input with no messages and truncated input with an error', () => {
    expect(decodeGrib2(new TextEncoder().encode('hello world, not grib'))).toEqual([]);
    const buf = readFileSync(join(dir, files[1]));
    expect(() => decodeGrib2(buf.subarray(0, 2000))).toThrow();
  });
});
