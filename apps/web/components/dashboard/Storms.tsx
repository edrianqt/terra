'use client';
import type { UseQueryResult } from '@tanstack/react-query';
import type { CyclonePayload } from '@/lib/useTracks';
import { basinName } from '@/lib/tracksMeta';
import { fmtAgo, fmtCoord, fmtUtc } from '@/lib/format';
import { useTerra } from '@/stores/terra';

export function StormCard({ id, payload }: { id: string; payload: CyclonePayload | undefined }) {
  const select = useTerra((s) => s.select);
  const st = payload?.ibtracs.storms.find((s) => `trk:${s.sid}` === id);
  if (!st)
    return (
      <div className="inspector-inner">
        <h2 className="panel-label">Inspector</h2>
        <section className="card"><p className="fine">{payload ? 'This storm is no longer in the IBTrACS active list.' : 'Loading tracks…'}</p></section>
      </div>
    );
  const p = st.latest;
  return (
    <div className="inspector-inner">
      <h2 className="panel-label">Inspector</h2>
      <section className="card" aria-label="Selected storm">
        <h3 className="card-title">Tropical cyclone</h3>
        <p className="card-main">{st.name === 'NOT_NAMED' ? 'Unnamed system' : st.name}</p>
        <p className="fine num">{basinName(st.basin)} · season {st.season} · IBTrACS {st.sid}</p>
      </section>
      <section className="card" aria-label="Latest best-track fix">
        <h3 className="card-title">Latest best-track fix</h3>
        <dl className="kv num">
          <dt>Time</dt>
          <dd>{fmtUtc(p.t)} ({fmtAgo(p.t)})</dd>
          <dt>Position</dt>
          <dd>{fmtCoord(p.lon, p.lat)}</dd>
          <dt>Max wind</dt>
          <dd>{p.windKt == null ? '—' : `${p.windKt} kt`} {p.windSource && <span className="muted">· {p.windSource}</span>}</dd>
          <dt>Pressure</dt>
          <dd>{p.presMb == null ? '—' : `${p.presMb} mb`}</dd>
          <dt>Peak so far</dt>
          <dd>{st.maxWindKt == null ? '—' : `${st.maxWindKt} kt`}</dd>
          <dt>Fixes</dt>
          <dd>{st.points.length} since {st.points[0].t.slice(0, 10)}</dd>
        </dl>
      </section>
      <section className="card" aria-label="Source">
        <h3 className="card-title">Source / quality</h3>
        <p className="fine">
          NOAA NCEI IBTrACS v04r01, track type <span className="num">{st.trackType}</span>. Provisional best track: past positions only, no forecast, subject to revision. Wind averaging differs between agencies.
        </p>
        <ul className="links">
          <li><a href="https://www.ncei.noaa.gov/products/international-best-track-archive" target="_blank" rel="noopener noreferrer">IBTrACS ↗</a></li>
        </ul>
        <p className="fine">For forecasts and warnings, follow the responsible agency (e.g. JTWC, RSMC Nadi / La Réunion, PAGASA, JMA, NHC).</p>
        <button className="btn ghost" onClick={() => select(null)}>Clear selection</button>
      </section>
    </div>
  );
}

export function StormList({ q }: { q: UseQueryResult<CyclonePayload> }) {
  const select = useTerra((s) => s.select);
  const selectedId = useTerra((s) => s.selectedId);
  const ib = q.data?.ibtracs;
  const nhc = q.data?.nhc;
  return (
    <section className="evlist" aria-labelledby="trk-h">
      <div className="evlist-head">
        <h2 id="trk-h" className="panel-label">Cyclone tracks <span className="num muted">{ib?.storms.length ?? 0}</span></h2>
      </div>
      {q.isError && <p className="fine warn-text">Track sources unavailable: {String(q.error.message)}</p>}
      {ib && !ib.ok && <p className="fine warn-text">IBTrACS {ib.fetchedAt ? `stale (${ib.error})` : `unavailable (${ib.error})`}</p>}
      {ib && ib.storms.length === 0 && ib.fetchedAt && <p className="fine">No active systems in IBTrACS (checked {fmtAgo(ib.fetchedAt)}).</p>}
      <ul className="evlist-ul">
        {ib?.storms.map((s) => {
          const id = `trk:${s.sid}`;
          return (
            <li key={id}>
              <button className={`ev${selectedId === id ? ' sel' : ''}`} onClick={() => select(id)}>
                <span className="ev-mag num" style={{ borderColor: '#438EFF' }}>
                  <span className="sr-only">latest wind </span>
                  {s.latest.windKt ?? '—'}
                  <span className="sr-only">{s.latest.windKt == null ? ' (unknown)' : ' knots'}</span>
                </span>
                <span className="ev-text">
                  <span className="ev-title">{s.name === 'NOT_NAMED' ? 'Unnamed system' : s.name} · {basinName(s.basin)}</span>
                  <span className="ev-sub num">kt · last fix {fmtAgo(s.latest.t)} · {s.points.length} fixes</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {nhc && (
        <p className="fine">
          NHC (Atlantic, E/C Pacific): {nhc.storms.length === 0 ? 'no active storms' : nhc.storms.map((s) => `${s.name} (${s.classification ?? '—'})`).join(', ')}
          {nhc.storms.length === 0 ? '' : '. '}
          {nhc.storms.map((s) => s.publicAdvisory?.url && <a key={s.id} href={s.publicAdvisory.url} target="_blank" rel="noopener noreferrer"> advisory ↗</a>)}
        </p>
      )}
    </section>
  );
}
