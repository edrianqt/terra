/** Independent TypeScript re-implementation of the ERA5 anomaly method (the published product is built in
 *  Python by scripts/climate/compute_anomalies.py). Used by the Phase 6 gate to recompute the statistics. */
export type PointSeries = { id: string; grid_lat: number; monthly: Record<string, Record<string, number | null>> };

const BASE_FROM = 1991;
const BASE_TO = 2020;

export function climatology(series: Record<string, number | null>, minYears = 25): Array<number | null> {
  const out: Array<number | null> = [];
  for (let m = 1; m <= 12; m++) {
    const vals: number[] = [];
    for (let y = BASE_FROM; y <= BASE_TO; y++) {
      const v = series[`${y}-${String(m).padStart(2, '0')}`];
      if (v != null) vals.push(v);
    }
    out.push(vals.length >= minYears ? vals.reduce((a, b) => a + b, 0) / vals.length : null);
  }
  return out;
}

/** Area-weighted (cos lat) regional anomaly for one month; null when < minWeight of the total weight has data. */
export function regionalAnomaly(points: PointSeries[], variable: string, ym: string, minWeight = 0.9): number | null {
  const m = Number(ym.slice(5, 7));
  let num = 0;
  let wt = 0;
  let total = 0;
  for (const p of points) {
    const w = Math.cos((p.grid_lat * Math.PI) / 180);
    total += w;
    const v = p.monthly[variable]?.[ym];
    const c = climatology(p.monthly[variable] ?? {})[m - 1];
    if (v == null || c == null) continue;
    num += w * (v - c);
    wt += w;
  }
  return wt >= minWeight * total ? num / wt : null;
}

export function olsSlope(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  return sxy / sxx;
}
