'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useNowSeconds } from '@/lib/useBrowser';
import type { CanonicalEvent } from '@terra/contracts';
import { PH, fmtRegionTime, inRegion } from '@/lib/regions';
import { useRegionEvents } from '@/lib/useRegionEvents';
import { useCyclones } from '@/lib/useTracks';
import { WINDOWS, type TimeWindow } from '@/lib/layers';
import { fmtAgo, fmtNum, fmtUtc } from '@/lib/format';
import { toCsv, downloadCsv } from '@/lib/csv';

const place = (e: CanonicalEvent) => String(e.rawMetadata.place ?? e.title);

function Clock() {
  const sec = useNowSeconds();
  const now = sec == null ? null : sec * 1000;
  // Same structure as the live clock so nothing shifts when it starts.
  if (now == null)
    return (
      <p className="ph-clock num" aria-hidden>
        ---, -- --- --:--:-- <span className="muted">PhST (UTC+8)</span>
        <span className="ph-clock-utc">--:--:-- UTC</span>
      </p>
    );
  const ph = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: PH.tz }).format(now);
  return (
    <p className="ph-clock num" role="group" aria-label="Current time">
      {ph} <span className="muted">PhST (UTC+8)</span>
      <span className="ph-clock-utc">{new Date(now).toISOString().slice(11, 19)} UTC</span>
    </p>
  );
}

export function PhilippinesLive() {
  const [win, setWin] = useState<TimeWindow>('7d');
  const q = useRegionEvents(PH, win);
  const cyc = useCyclones(true);

  const quakes = useMemo(() => q.events.filter((e) => e.category === 'earthquakes').sort((a, b) => (a.observedAt < b.observedAt ? 1 : -1)), [q.events]);
  const strongest = useMemo(() => quakes.reduce<CanonicalEvent | null>((m, e) => ((e.magnitude ?? -9) > (m?.magnitude ?? -9) ? e : m), null), [quakes]);
  const m45 = quakes.filter((e) => (e.magnitude ?? 0) >= 4.5).length;
  const others = useMemo(() => q.events.filter((e) => e.category !== 'earthquakes'), [q.events]);
  const byCat = (c: string) => others.filter((e) => e.category === c);

  // Storms whose latest IBTrACS fix lies inside the PAR, and that fix is recent (within 72 h).
  const storms = useMemo(() => {
    const list = cyc.data?.ibtracs.storms ?? [];
    const now = cyc.dataUpdatedAt;
    return list.filter((s) => inRegion(PH, [s.latest.lon, s.latest.lat]) && now - Date.parse(s.latest.t) < 72 * 3_600_000);
  }, [cyc.data, cyc.dataUpdatedAt]);

  const prov = q.data?.providers ?? [];
  const degraded = prov.filter((p) => !p.ok || p.stale);
  const feedNote = WINDOWS[win].note;

  const exportCsv = () =>
    downloadCsv(
      `terra-ph-par-earthquakes-${win}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        ['time_utc', 'time_phst', 'magnitude', 'mag_type', 'depth_km', 'longitude', 'latitude', 'place', 'status', 'source_url'],
        quakes.map((e) => {
          const [lon, lat] = e.geometry.coordinates as number[];
          return [e.observedAt, fmtRegionTime(e.observedAt), e.magnitude, String(e.rawMetadata.magType ?? ''), e.depthKm, lon, lat, place(e), e.quality, e.sourceUrl];
        }),
      ),
    );

  return (
    <>
      <div className="ph-hero">
        <Clock />
        <Link className="btn primary" href={`/monitor?region=ph&layers=earthquakes,cyclones,volcanoes&w=${win}`}>Open the regional monitor →</Link>
      </div>

      <div className="ph-head">
        <h2 id="ph-now">Inside the PAR</h2>
        <div className="seg small" role="radiogroup" aria-label="Time window">
          {(Object.keys(WINDOWS) as TimeWindow[]).map((w) => (
            <button key={w} role="radio" aria-checked={win === w} className={win === w ? 'on' : ''} onClick={() => setWin(w)}>{WINDOWS[w].label}</button>
          ))}
        </div>
      </div>

      {q.isError && !q.data && <p className="note bad" role="status">Event feeds unavailable ({String(q.error?.message)}). No counts are shown rather than guessed.</p>}
      {degraded.length > 0 && <p className="note warn" role="status">{degraded.map((p) => `${p.provider.toUpperCase()}: ${p.stale ? 'stale' : 'unavailable'}${p.fetchedAt ? ` (last update ${fmtAgo(p.fetchedAt)})` : ''}`).join(' · ')}</p>}

      <div className="tiles" aria-busy={!q.data}>
        <div className="card tile">
          <p className="card-title">Earthquakes</p>
          <p className="tile-n num">{q.data ? quakes.length : '—'}</p>
          <p className="fine">{q.data ? `${m45} at M4.5 or above` : 'Loading…'}{feedNote ? ` · ${feedNote}` : ''}</p>
        </div>
        <div className="card tile">
          <p className="card-title">Strongest</p>
          {strongest ? (
            <>
              <p className="tile-n num">M{fmtNum(strongest.magnitude)}</p>
              <p className="fine">{place(strongest)} · {fmtRegionTime(strongest.observedAt)}</p>
            </>
          ) : (
            <p className="fine">{q.data ? 'No earthquakes in this window.' : 'Loading…'}</p>
          )}
        </div>
        <div className="card tile">
          <p className="card-title">Tropical cyclones in the PAR</p>
          {cyc.isError && !cyc.data ? (
            <p className="fine">IBTrACS unavailable.</p>
          ) : !cyc.data ? (
            <p className="fine">Loading…</p>
          ) : storms.length ? (
            <>
              <p className="tile-n num">{storms.length}</p>
              <p className="fine">{storms.map((s) => `${s.name} (${s.latest.windKt ?? '—'} kt, last fix ${fmtAgo(s.latest.t)})`).join('; ')}</p>
            </>
          ) : (
            <>
              <p className="tile-n num">0</p>
              <p className="fine">No IBTrACS-active storm has a fix inside the PAR in the last 72 h. International names; PAGASA assigns local names.</p>
            </>
          )}
        </div>
        <div className="card tile">
          <p className="card-title">Volcano, storm and fire events</p>
          <p className="tile-n num">{q.data ? others.length : '—'}</p>
          <p className="fine">
            {q.data ? `${byCat('volcanoes').length} volcano · ${byCat('severeStorms').length} storm · ${byCat('wildfires').length} wildfire (NASA EONET)` : 'Loading…'}
          </p>
        </div>
      </div>

      <div className="ph-head">
        <h2 id="ph-quakes">Recent earthquakes</h2>
        <button className="btn small" onClick={exportCsv} disabled={!quakes.length}>Download CSV</button>
      </div>
      <p className="fine">
        USGS locations and magnitudes. PHIVOLCS publishes its own solutions, which can differ in magnitude, location and time, and it reports smaller local events that USGS does not. For official information use PHIVOLCS.
      </p>
      <div className="ph-quake-area">
      {quakes.length === 0 ? (
        <p className="fine">{q.data ? 'No earthquakes inside the PAR in this window.' : 'Loading…'}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Earthquakes inside the Philippine Area of Responsibility, newest first</caption>
            <thead>
              <tr><th scope="col">Time (PhST)</th><th scope="col">Mag</th><th scope="col">Depth</th><th scope="col">Place</th><th scope="col">Source</th></tr>
            </thead>
            <tbody>
              {quakes.slice(0, 25).map((e) => (
                <tr key={e.id}>
                  <td className="num" title={fmtUtc(e.observedAt)}>{fmtRegionTime(e.observedAt)}</td>
                  <td className="num">{fmtNum(e.magnitude)} {String(e.rawMetadata.magType ?? '')}</td>
                  <td className="num">{e.depthKm != null ? `${fmtNum(e.depthKm, 0)} km` : '—'}</td>
                  <td>{place(e)}</td>
                  <td><a href={e.sourceUrl ?? undefined} target="_blank" rel="noopener noreferrer">USGS</a></td>
                </tr>
              ))}
            </tbody>
          </table>
          {quakes.length > 25 && <p className="fine">Showing 25 of {quakes.length}. The CSV has all of them.</p>}
        </div>
      )}
      </div>
    </>
  );
}
