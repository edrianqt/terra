import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildGfsFields, candidateRuns, forecastHourFor, nomadsUrl } from '@/lib/server/gfs';
import { decodeFields } from '@/lib/fieldsFormat';
import { OmAirQuality, OmForecast, readingsFrom } from '@/lib/server/point';
import { parseFirmsCsv, FIRMS_HEADER } from '@/lib/server/firms';
import { fixture } from './helpers';

const nomads = join(__dirname, '..', '..', 'data', 'fixtures', 'nomads');

describe('GFS run selection', () => {
  const H = 3_600_000;
  it('waits for publication lag and steps back whole cycles', () => {
    const now = Date.parse('2026-12-11T07:53:00Z');
    expect(candidateRuns(now).map((d) => d.toISOString())).toEqual(['2026-12-11T00:00:00.000Z', '2026-12-10T18:00:00.000Z', '2026-12-10T12:00:00.000Z']);
    expect(candidateRuns(Date.parse('2026-12-11T11:01:00Z'))[0].toISOString()).toBe('2026-12-11T06:00:00.000Z');
  });
  it('picks the 3-hourly step nearest to now', () => {
    const run = new Date('2026-12-11T00:00:00Z');
    expect(forecastHourFor(run, run.getTime() + 7.9 * H)).toBe(9);
    expect(forecastHourFor(run, run.getTime() + 7.4 * H)).toBe(6);
  });
  it('builds the documented NOMADS filter URL', () => {
    expect(nomadsUrl(new Date('2026-12-11T00:00:00Z'), 6)).toContain('dir=%2Fgfs.20261211%2F00%2Fatmos&file=gfs.t00z.pgrb2.1p00.f006');
  });
});

describe('GFS field file (fixture f006) vs eccodes', () => {
  const file = '2026-12-11_gfs_00z_f006_uv10m_t2m_1p00.grib2';
  const ref = JSON.parse(readFileSync(join(nomads, file + '.eccodes.json'), 'utf8'));
  const { bytes, header } = buildGfsFields(readFileSync(join(nomads, file)), 'fixture', '2026-12-11T08:00:00Z');
  const { header: h2, data } = decodeFields(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  it('header carries run, valid time and units', () => {
    expect(h2).toEqual(header);
    expect(h2.refTime).toBe('2026-12-11T00:00:00Z');
    expect(h2.validTime).toBe('2026-12-11T06:00:00Z');
    expect(h2.vars.map((v) => `${v.name}:${v.units}`)).toEqual(['u10:m/s', 'v10:m/s', 't2m:°C']);
  });
  it('quantised values stay within 0.005 of the eccodes source grid (K→°C labelled)', () => {
    const by = Object.fromEntries(ref.messages.map((m: { shortName: string }) => [m.shortName, m]));
    for (const [name, short, off] of [['u10', '10u', 0], ['v10', '10v', 0], ['t2m', '2t', 273.15]] as const) {
      for (const [i, v] of Object.entries(by[short].samples)) expect(Math.abs(data[name][Number(i)] - ((v as number) - off))).toBeLessThan(0.0051);
    }
  });
  it('binary is compact (3 × 360 × 181 int16 + header)', () => {
    expect(bytes.length).toBeLessThan(3 * 360 * 181 * 2 + 2000);
  });
});

describe('Open-Meteo point conditions (fixtures)', () => {
  const w = OmForecast.parse(fixture('open-meteo', 'point_current.json'));
  const a = OmAirQuality.parse(fixture('open-meteo', 'point_aq.json'));
  it('passes units through verbatim and labels accumulated precipitation', () => {
    const r = readingsFrom(w, ['temperature_2m', 'wind_speed_10m', 'precipitation']);
    expect(r.map((x) => x.unit)).toEqual(['°C', 'm/s', 'mm']);
    expect(r[2].note).toMatch(/^total over the 15 min before 2026-12-11T07:45:00Z$/);
  });
  it('air quality units preserved', () => {
    expect(readingsFrom(a, ['pm2_5', 'us_aqi']).map((x) => x.unit)).toEqual(['μg/m³', 'USAQI']);
  });
  it('rejects payloads missing requested variables', () => {
    const bad = structuredClone(fixture('open-meteo', 'point_current.json')) as { current: Record<string, unknown> };
    delete bad.current.wind_speed_10m;
    expect(OmForecast.safeParse(bad).success).toBe(false);
  });
});

describe('FIRMS CSV parser (documented header; synthetic rows — live verification pending K-012)', () => {
  const head = FIRMS_HEADER.join(',');
  it('parses rows to UTC times, keeps FRP and confidence verbatim, rejects bad coordinates', () => {
    const csv = [head, '14.5,121.0,330.1,0.4,0.4,2026-12-11,0532,N20,VIIRS,n,2.0NRT,290.2,5.6,D', '95.0,10,300,0.4,0.4,2026-12-11,0100,N20,VIIRS,l,2.0NRT,280,1.0,N', '1,2,300,0.4,0.4,2026-12-11,45,N20,VIIRS,h,2.0NRT,280,,N'].join('\n');
    const r = parseFirmsCsv(csv);
    expect(r.rejected).toBe(1);
    expect(r.hotspots[0]).toEqual({ lon: 121, lat: 14.5, acquiredAt: '2026-12-11T05:32:00Z', frpMW: 5.6, confidence: 'n', brightnessK: 330.1, daynight: 'D' });
    expect(r.hotspots[1].acquiredAt).toBe('2026-12-11T00:45:00Z');
    expect(r.hotspots[1].frpMW).toBeNull();
  });
  it('fails loudly if the header changes', () => {
    expect(() => parseFirmsCsv('lat,lon\n1,2')).toThrow(/missing column/);
  });
});
