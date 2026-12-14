'use client';
import { fmtAgo, fmtCoord, fmtUtc } from '@/lib/format';
import { usePoint, type GfsField } from '@/lib/useWeather';
import { sampleUV } from '@/components/globe/wind';
import { useTerra } from '@/stores/terra';

const compass = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];

export function PointCard({ gfs }: { gfs: GfsField | null }) {
  const probe = useTerra((s) => s.probe);
  const setProbe = useTerra((s) => s.setProbe);
  const q = usePoint(probe);
  if (!probe) return null;
  const g = gfs
    ? (() => {
        const [u, v] = sampleUV(gfs.u, gfs.v, probe.lon, probe.lat);
        const [t] = sampleUV(gfs.t, gfs.t, probe.lon, probe.lat);
        const from = (Math.atan2(-u, -v) * 180) / Math.PI;
        return { speed: Math.hypot(u, v), from: (from + 360) % 360, t };
      })()
    : null;
  return (
    <section className="card" aria-label="Conditions at point">
      <h3 className="card-title">Conditions at point</h3>
      <p className="card-main num">{fmtCoord(probe.lon, probe.lat)}</p>
      {q.isLoading && <p className="fine">Loading Open-Meteo…</p>}
      {q.isError && <p className="fine warn-text">Open-Meteo unavailable ({String(q.error.message)}).</p>}
      {q.data?.stale && <p role="status" className="fine warn-text">Refresh failed. Showing cached Open-Meteo readings.</p>}
      {q.data?.weather && (
        <>
          <p className="fine num">
            Open-Meteo, {fmtUtc(q.data.weather.time)} ({fmtAgo(q.data.weather.time)}) · grid point {fmtCoord(q.data.gridPoint.lon, q.data.gridPoint.lat)}
          </p>
          <dl className="kv num">
            {q.data.weather.readings.map((r) => (
              <div key={r.key} style={{ display: 'contents' }}>
                <dt>{r.label}</dt>
                <dd title={r.note}>
                  {r.value == null ? '—' : r.key === 'wind_direction_10m' ? `${r.value}${r.unit} (${compass(r.value)})` : `${r.value} ${r.unit}`}
                  {r.note && r.key === 'precipitation' && <span className="muted"> ({r.note.replace(/ before .*/, '')})</span>}
                </dd>
              </div>
            ))}
            {q.data.air?.readings.map((r) => (
              <div key={r.key} style={{ display: 'contents' }}>
                <dt>{r.label}</dt>
                <dd>{r.value == null ? '—' : `${r.value} ${r.unit}`}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {g && (
        <p className="fine num">
          NOAA GFS here (valid {fmtUtc(gfs!.header.validTime).slice(5, 16)}Z): {g.speed.toFixed(1)} m/s from {Math.round(g.from)}° ({compass(g.from)}), {g.t.toFixed(1)} °C. Interpolated from the 1° grid.
        </p>
      )}
      <p className="fine">Model values (CC BY 4.0 Open-Meteo · NOAA), not station observations.</p>
      <button className="btn ghost" onClick={() => setProbe(null)}>Clear point</button>
    </section>
  );
}
