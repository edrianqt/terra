export const fmtUtc = (iso: string | number) => {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 19)} UTC`;
};
export const fmtUtcShort = (t: number) => {
  const d = new Date(t).toISOString();
  return `${d.slice(5, 10)} ${d.slice(11, 16)}Z`;
};
export function fmtAgo(iso: string | number, now = Date.now()) {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 0) {
    const m = Math.round(-s / 60);
    return m < 90 ? `in ${m} min` : `in ${Math.round(m / 60)} h`;
  }
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}
// Note: dateStyle/timeStyle cannot be combined with timeZoneName (RangeError), so fields are explicit.
export const fmtLocal = (iso: string, tz?: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz, timeZoneName: 'short' }).format(new Date(iso));
export const fmtCoord = (lon: number, lat: number) =>
  `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(3)}° ${lon >= 0 ? 'E' : 'W'}`;
export const fmtNum = (n: number | null | undefined, d = 1) => (n == null ? '—' : n.toFixed(d));
