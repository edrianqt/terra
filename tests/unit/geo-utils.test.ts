import { describe, expect, it } from 'vitest';
import { distanceKm, inBBox, splitAntimeridian, wrapLon, anchorOf } from '@terra/geo-utils';

describe('geo-utils', () => {
  it('wraps longitudes', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(wrapLon(-190)).toBe(170);
    expect(wrapLon(180)).toBe(180);
    expect(wrapLon(540)).toBe(180);
  });
  it('bbox containment incl. antimeridian-crossing boxes', () => {
    expect(inBBox([121, 14.6], [116, 4, 127, 21])).toBe(true);
    expect(inBBox([179, 0], [170, -10, -170, 10])).toBe(true);
    expect(inBBox([-175, 0], [170, -10, -170, 10])).toBe(true);
    expect(inBBox([0, 0], [170, -10, -170, 10])).toBe(false);
  });
  it('splits a track crossing the dateline and interpolates the crossing latitude', () => {
    const parts = splitAntimeridian([[170, 10], [178, 12], [-176, 14], [-170, 16]]);
    expect(parts).toHaveLength(2);
    expect(parts[0].at(-1)![0]).toBe(180);
    expect(parts[1][0][0]).toBe(-180);
    expect(parts[0].at(-1)![1]).toBeCloseTo(12 + (2 / 6) * 2, 6);
    expect(parts[1][0][1]).toBeCloseTo(parts[0].at(-1)![1], 9);
  });
  it('does not split tracks that stay on one side', () => {
    expect(splitAntimeridian([[10, 0], [20, 0], [30, 0]])).toHaveLength(1);
  });
  it('great-circle distance: Manila → Tokyo ≈ 2,999 km (haversine, R = 6371.0088 km)', () => {
    expect(distanceKm([120.9842, 14.5995], [139.6917, 35.6895])).toBeGreaterThan(2950);
    expect(distanceKm([120.9842, 14.5995], [139.6917, 35.6895])).toBeLessThan(3050);
    expect(distanceKm([0, 0], [180, 0])).toBeCloseTo(Math.PI * 6371.0088, 3);
  });
  it('anchors lines at their last vertex', () => {
    expect(anchorOf({ type: 'LineString', coordinates: [[0, 0], [5, 5]] })).toEqual([5, 5]);
  });
});
