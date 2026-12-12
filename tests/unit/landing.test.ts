import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildGfsFields } from '@/lib/server/gfs';
import { decodeFields } from '@/lib/fieldsFormat';
import { globalMean, maxWind, zonalMean } from '@/lib/fieldStats';

const f = join(__dirname, '..', '..', 'data', 'fixtures', 'nomads', '2026-12-11_gfs_00z_f006_uv10m_t2m_1p00.grib2');

describe('landing field statistics vs independent numpy/eccodes recompute', () => {
  const ref = JSON.parse(readFileSync(f + '.stats.json', 'utf8'));
  const { bytes } = buildGfsFields(readFileSync(f), 'fixture', 'x');
  const { data } = decodeFields(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  it('area-weighted global mean 2 m temperature', () => expect(globalMean(data.t2m)).toBeCloseTo(ref.globalMeanT2mC, 2));
  it('max 10 m wind speed and its grid location', () => {
    const m = maxWind(data.u10, data.v10);
    expect(m.ms).toBeCloseTo(ref.maxWind.ms, 1);
    expect([m.lat, m.lon]).toEqual([ref.maxWind.lat, ref.maxWind.lon]);
  });
  it('zonal means every 10°', () => {
    const z = zonalMean(data.t2m);
    ref.zonalMeanT2mC_every10deg.forEach((v: number, k: number) => expect(z[k * 10]).toBeCloseTo(v, 2));
  });
});
