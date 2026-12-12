// Pure geospatial helpers. Longitude first, degrees, WGS84.

export type LonLat = [number, number, ...number[]];
export type BBox = [west: number, south: number, east: number, north: number];

/** Wrap longitude to [-180, 180). */
export function wrapLon(lon: number): number {
  const w = ((((lon + 180) % 360) + 360) % 360) - 180;
  return w === -180 && lon > 0 ? 180 : w;
}

/** Point-in-bbox that understands boxes crossing the antimeridian (west > east). */
export function inBBox([lon, lat]: LonLat, [w, s, e, n]: BBox): boolean {
  if (lat < s || lat > n) return false;
  const x = wrapLon(lon);
  return w <= e ? x >= w && x <= e : x >= w || x <= e;
}

/**
 * Split a polyline wherever consecutive vertices jump across the antimeridian
 * (|Δlon| > 180), interpolating the crossing latitude so each piece ends at ±180.
 */
export function splitAntimeridian(coords: LonLat[]): LonLat[][] {
  if (coords.length < 2) return [coords.slice()];
  const parts: LonLat[][] = [[coords[0]]];
  for (let i = 1; i < coords.length; i++) {
    const [lon0, lat0] = coords[i - 1];
    const [lon1, lat1] = coords[i];
    const d = lon1 - lon0;
    if (Math.abs(d) > 180) {
      const edge0 = lon0 > 0 ? 180 : -180;
      const lon1u = lon1 + (lon0 > 0 ? 360 : -360); // unwrap next point next to edge0
      const t = (edge0 - lon0) / (lon1u - lon0);
      const latX = lat0 + t * (lat1 - lat0);
      parts[parts.length - 1].push([edge0, latX]);
      parts.push([[-edge0, latX], coords[i]]);
    } else {
      parts[parts.length - 1].push(coords[i]);
    }
  }
  return parts;
}

const R_EARTH_KM = 6371.0088; // IUGG mean radius
/** Great-circle distance (haversine), km. */
export function distanceKm([lon1, lat1]: LonLat, [lon2, lat2]: LonLat): number {
  const r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r;
  const dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Representative point of a geometry (Point itself, last vertex of a line, first ring centroid of a polygon). */
export function anchorOf(g: { type: string; coordinates: unknown }): LonLat {
  if (g.type === 'Point') return g.coordinates as LonLat;
  if (g.type === 'LineString') {
    const c = g.coordinates as LonLat[];
    return c[c.length - 1];
  }
  const ring = (g.coordinates as LonLat[][])[0];
  let x = 0;
  let y = 0;
  const n = ring.length - 1 || 1;
  for (let i = 0; i < n; i++) {
    x += ring[i][0];
    y += ring[i][1];
  }
  return [x / n, y / n];
}

/** 10° graticule lines as lon/lat polylines (for the reference-style globe grid). */
export function graticule(step = 30, sample = 2): { meridians: LonLat[][]; parallels: LonLat[][] } {
  const meridians: LonLat[][] = [];
  const parallels: LonLat[][] = [];
  for (let lon = -180; lon < 180; lon += step) {
    const line: LonLat[] = [];
    for (let lat = -88; lat <= 88; lat += sample) line.push([lon, lat]);
    meridians.push(line);
  }
  for (let lat = -60; lat <= 60; lat += step) {
    const line: LonLat[] = [];
    for (let lon = -180; lon <= 180; lon += sample) line.push([lon, lat]);
    parallels.push(line);
  }
  return { meridians, parallels };
}

/** Point-in-polygon (even-odd ray casting) for a closed lon/lat ring that does not cross the antimeridian.
 *  Points on an edge or vertex count as inside, so a boundary-sitting event is never silently dropped. */
export function inPolygon([lon, lat]: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    // On-segment test (collinear and within the segment's bounding box).
    const cross = (lon - xi) * (yj - yi) - (lat - yi) * (xj - xi);
    if (Math.abs(cross) < 1e-9 && lon >= Math.min(xi, xj) - 1e-9 && lon <= Math.max(xi, xj) + 1e-9 && lat >= Math.min(yi, yj) - 1e-9 && lat <= Math.max(yi, yj) + 1e-9) return true;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
