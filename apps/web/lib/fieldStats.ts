// Summary statistics of a GFS 1° field (lat 90→-90, lon 0→359), area-weighted by cos(latitude).
export function globalMean(a: Float32Array): number {
  let s = 0;
  let w = 0;
  for (let j = 0; j < 181; j++) {
    const cw = Math.cos(((90 - j) * Math.PI) / 180);
    for (let i = 0; i < 360; i++) {
      s += a[j * 360 + i] * cw;
      w += cw;
    }
  }
  return s / w;
}

export function maxWind(u: Float32Array, v: Float32Array): { ms: number; lat: number; lon: number } {
  let best = -1;
  let k = 0;
  for (let n = 0; n < u.length; n++) {
    const s = Math.hypot(u[n], v[n]);
    if (s > best) {
      best = s;
      k = n;
    }
  }
  const j = Math.floor(k / 360);
  const i = k % 360;
  return { ms: best, lat: 90 - j, lon: i <= 180 ? i : i - 360 };
}

/** Zonal (east–west) mean for each latitude row. */
export function zonalMean(a: Float32Array): number[] {
  const out: number[] = [];
  for (let j = 0; j < 181; j++) {
    let s = 0;
    for (let i = 0; i < 360; i++) s += a[j * 360 + i];
    out.push(s / 360);
  }
  return out;
}
