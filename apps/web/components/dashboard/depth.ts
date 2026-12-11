import { DEPTH_STOPS } from '@/lib/layers';
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** CSS colour for a depth, same ramp as the globe. */
export function depthCss(km: number | null): string {
  if (km == null) return '#8294A8';
  const s = DEPTH_STOPS;
  if (km <= s[0].km) return s[0].color;
  for (let i = 1; i < s.length; i++) {
    if (km <= s[i].km) {
      const t = (km - s[i - 1].km) / (s[i].km - s[i - 1].km);
      const a = hex(s[i - 1].color), b = hex(s[i].color);
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * t)).join(',')})`;
    }
  }
  return s[s.length - 1].color;
}
