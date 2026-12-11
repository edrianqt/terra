'use client';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { ELEMENTS_STALE_DAYS, epochMs, periodMin, stateAt, toSatrec } from '@/lib/orbits';
import type { SatPayload } from '@/lib/useTracks';
import { fmtAgo, fmtCoord, fmtUtc } from '@/lib/format';
import { useTerra } from '@/stores/terra';
import { SAT_GROUPS } from '@/lib/tracksMeta';

export function SatelliteCard({ id, payload }: { id: string; payload: SatPayload | undefined }) {
  const select = useTerra((s) => s.select);
  const sat = payload?.data.find((s) => `sat:${s.NORAD_CAT_ID}` === id) ?? null;
  const rec = useMemo(() => (sat ? toSatrec(sat) : null), [sat]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!sat || !rec)
    return (
      <div className="inspector-inner">
        <h2 className="panel-label">Inspector</h2>
        <section className="card" aria-label="Satellite">
          <p className="fine">{payload ? 'This satellite is not in the tracked groups.' : 'Loading orbital elements…'}</p>
        </section>
      </div>
    );
  const st = stateAt(rec, new Date(now));
  const ep = epochMs(sat);
  const ageDays = (now - ep) / 86_400_000;
  const stale = ageDays > ELEMENTS_STALE_DAYS;
  return (
    <div className="inspector-inner">
      <h2 className="panel-label">Inspector</h2>
      <section className="card" aria-label="Selected satellite">
        <h3 className="card-title">Selected satellite</h3>
        <p className="card-main">{sat.OBJECT_NAME}</p>
        <p className="fine num">NORAD {sat.NORAD_CAT_ID} · {sat.OBJECT_ID} · {SAT_GROUPS[sat.GROUP]}</p>
      </section>
      <section className="card" aria-label="Calculated position">
        <h3 className="card-title">Calculated position</h3>
        {st ? (
          <dl className="kv num">
            <dt>Time</dt>
            <dd>{fmtUtc(now)}</dd>
            <dt>Sub-point</dt>
            <dd>{fmtCoord(st.lon, st.lat)}</dd>
            <dt>Altitude</dt>
            <dd>{st.altKm.toFixed(1)} km</dd>
            <dt>Speed</dt>
            <dd>{st.speedKmS.toFixed(2)} km/s (inertial)</dd>
          </dl>
        ) : (
          <p className="fine warn-text">SGP4 could not propagate these elements to now (possible decay).</p>
        )}
        <p className="fine">SGP4 propagation of published orbital elements, not live telemetry.</p>
      </section>
      <section className="card" aria-label="Orbital elements">
        <h3 className="card-title">Orbital elements</h3>
        <dl className="kv num">
          <dt>Epoch</dt>
          <dd>{fmtUtc(ep)}</dd>
          <dt>Age</dt>
          <dd className={stale ? 'warn-text' : ''}>{fmtAgo(ep, now)}{stale ? ` — older than ${ELEMENTS_STALE_DAYS} days, accuracy reduced` : ''}</dd>
          <dt>Period</dt>
          <dd>{periodMin(sat).toFixed(1)} min</dd>
          <dt>Inclination</dt>
          <dd>{Number(sat.INCLINATION).toFixed(2)}°</dd>
          <dt>Eccentricity</dt>
          <dd>{Number(sat.ECCENTRICITY).toFixed(5)}</dd>
        </dl>
        <ul className="links">
          <li>
            <a href={`https://celestrak.org/NORAD/elements/gp.php?CATNR=${sat.NORAD_CAT_ID}&FORMAT=json`} target="_blank" rel="noopener noreferrer">CelesTrak elements ↗</a>
          </li>
        </ul>
        <p className="fine">Teal line: the next orbit, drawn relative to the rotating Earth.</p>
        <button className="btn ghost" onClick={() => select(null)}>Clear selection</button>
      </section>
    </div>
  );
}

export function SatelliteList({ q }: { q: UseQueryResult<SatPayload> }) {
  const select = useTerra((s) => s.select);
  const selectedId = useTerra((s) => s.selectedId);
  const [filter, setFilter] = useState('');
  const sats = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (q.data?.data ?? []).filter((s) => !f || s.OBJECT_NAME.toLowerCase().includes(f) || String(s.NORAD_CAT_ID) === f);
    // Space stations first, then alphabetical.
    return list.sort((a, b) => (a.GROUP === 'stations' ? 0 : 1) - (b.GROUP === 'stations' ? 0 : 1) || a.OBJECT_NAME.localeCompare(b.OBJECT_NAME));
  }, [q.data, filter]);
  return (
    <section className="evlist" aria-labelledby="sat-h">
      <div className="evlist-head">
        <h2 id="sat-h" className="panel-label">Satellites <span className="num muted">{q.data?.data.length ?? 0}</span></h2>
      </div>
      {q.isError && <p className="fine warn-text">CelesTrak unavailable: {String(q.error.message)}. No positions are shown.</p>}
      {q.data?.groups.filter((g) => g.stale || !g.ok).map((g) => (
        <p key={g.group} className="fine warn-text">{g.group}: {g.fetchedAt ? `stale since ${fmtAgo(g.fetchedAt)}` : 'unavailable'} ({g.error})</p>
      ))}
      <input className="search" type="search" placeholder="Search name or NORAD id" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Search satellites" />
      <ul className="evlist-ul">
        {sats.slice(0, 60).map((s) => {
          const id = `sat:${s.NORAD_CAT_ID}`;
          return (
            <li key={id}>
              <button className={`ev${selectedId === id ? ' sel' : ''}`} onClick={() => select(id)}>
                <i className={`sym sym-${s.GROUP === 'stations' ? 'square' : 'circle'}`} style={{ color: s.GROUP === 'weather' ? '#438EFF' : s.GROUP === 'resource' ? '#4DE2BD' : '#F0F5FA' }} aria-hidden />
                <span className="ev-text">
                  <span className="ev-title">{s.OBJECT_NAME}</span>
                  <span className="ev-sub num">NORAD {s.NORAD_CAT_ID} · {SAT_GROUPS[s.GROUP]} · {periodMin(s).toFixed(0)} min</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {sats.length > 60 && <p className="fine">Showing 60 of {sats.length}. Search to narrow.</p>}
    </section>
  );
}
