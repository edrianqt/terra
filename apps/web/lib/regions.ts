import { anchorOf, inPolygon, type LonLat } from '@terra/geo-utils';
import type { CanonicalEvent } from '@terra/contracts';

export type RegionId = 'ph';
export type Region = {
  id: RegionId;
  name: string;
  areaName: string;
  /** Closed ring, lon/lat degrees. */
  ring: LonLat[];
  bbox: [number, number, number, number];
  camera: { lon: number; lat: number; height: number };
  tz: string;
  tzLabel: string;
  source: { label: string; url: string };
};

/** Philippine Area of Responsibility as published by PAGASA: 5°N 115°E, 15°N 115°E, 21°N 120°E, 25°N 120°E, 25°N 135°E, 5°N 135°E. */
export const PH: Region = {
  id: 'ph',
  name: 'Philippines',
  areaName: 'Philippine Area of Responsibility (PAR)',
  ring: [[115, 5], [115, 15], [120, 21], [120, 25], [135, 25], [135, 5], [115, 5]],
  bbox: [115, 5, 135, 25],
  camera: { lon: 123.5, lat: 13.5, height: 4_200_000 },
  tz: 'Asia/Manila',
  tzLabel: 'PhST',
  source: { label: 'PAGASA: Philippine Area of Responsibility', url: 'https://www.pagasa.dost.gov.ph/learning-tools/philippine-area-of-responsibility' },
};

export const REGIONS: Record<RegionId, Region> = { ph: PH };
export const isRegionId = (x: unknown): x is RegionId => x === 'ph';

export const inRegion = (r: Region, lonlat: LonLat) => inPolygon(lonlat, r.ring);
/** Events are placed by their anchor: the point, the latest track fix, or the polygon's centroid. */
export const eventInRegion = (r: Region, e: Pick<CanonicalEvent, 'geometry'>) => inRegion(r, anchorOf(e.geometry as { type: string; coordinates: unknown }));

/** "12 Dec 2026, 16:34 PhST" — Intl gives "GMT+8" for Asia/Manila, so the official abbreviation is appended explicitly. */
export function fmtRegionTime(iso: string | number, r: Region = PH, withDate = true) {
  const s = new Intl.DateTimeFormat('en-GB', { ...(withDate ? { day: 'numeric', month: 'short', year: 'numeric' } : {}), hour: '2-digit', minute: '2-digit', hour12: false, timeZone: r.tz }).format(new Date(iso));
  return `${s} ${r.tzLabel}`;
}
