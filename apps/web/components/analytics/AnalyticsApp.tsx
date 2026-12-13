'use client';
import { useEffect, useMemo, useState } from 'react';
import type { CanonicalEvent } from '@terra/contracts';
import { Bars } from '@/components/charts/Bars';
import { ClimatePanel } from '@/components/climate/ClimatePanel';
import { useEventsQuery } from '@/lib/useEvents';
import { useRegionEvents } from '@/lib/useRegionEvents';
import { useEventCounts } from '@/lib/useEventCounts';
import { PH } from '@/lib/regions';
import { WINDOWS, type TimeWindow } from '@/lib/layers';
import { fmtAgo } from '@/lib/format';
import { downloadCsv, toCsv } from '@/lib/csv';
import { useSearch } from '@/lib/useBrowser';

type Scope = 'global' | 'ph';
const EONET_CATS = [
  ['wildfires', 'Wildfires'],
  ['severeStorms', 'Severe storms'],
  ['volcanoes', 'Volcanoes'],
  ['seaLakeIce', 'Sea & lake ice'],
] as const;
const MAG_CLASSES: Array<[string, number, number]> = [
  ['Below M3', -Infinity, 3],
  ['M3–3.9', 3, 4],
  ['M4–4.9', 4, 5],
  ['M5–5.9', 5, 6],
  ['M6 and above', 6, Infinity],
];

/** Bucket key for a timestamp in a time zone: hour buckets for 24 h, day buckets otherwise. */
function bucketOf(t: number, tz: string, hourly: boolean) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
  return hourly ? `${p.year}-${p.month}-${p.day} ${p.hour}h` : `${p.year}-${p.month}-${p.day}`;
}

export function AnalyticsApp() {
  // The URL seeds the filters; a click overrides them.
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const [scopeSel, setScope] = useState<Scope | null>(null);
  const [winSel, setWin] = useState<TimeWindow | null>(null);
  const urlW = params.get('w');
  const scope: Scope = scopeSel ?? (params.get('region') === 'ph' ? 'ph' : 'global');
  const win: TimeWindow = winSel ?? (urlW && urlW in WINDOWS ? (urlW as TimeWindow) : '7d');
  useEffect(() => {
    if (scopeSel == null && winSel == null) return;
    const q = new URLSearchParams(location.search);
    if (scope === 'ph') q.set('region', 'ph');
    else q.delete('region');
    q.set('w', win);
    history.replaceState(history.state, '', `${location.pathname}?${q}${location.hash}`);
  }, [scope, win, scopeSel, winSel]);

  const gq = useEventsQuery(win, 'quakes', scope === 'global');
  const gc = useEventCounts(EONET_CATS.map((c) => c[0]), WINDOWS[win].ms);
  const rq = useRegionEvents(PH, win);
  const tz = scope === 'ph' ? PH.tz : 'UTC';
  const tzName = scope === 'ph' ? 'PhST' : 'UTC';

  const quakes: CanonicalEvent[] = useMemo(
    () => (scope === 'ph' ? rq.events.filter((e) => e.category === 'earthquakes') : (gq.data?.data ?? [])),
    [scope, rq.events, gq.data],
  );
  const loaded = scope === 'ph' ? !!rq.data : !!gq.data;
  const failed = scope === 'ph' ? rq.isError && !rq.data : gq.isError && !gq.data;
  const fetchedAt = scope === 'ph' ? rq.data?.fetchedAt : gq.data?.fetchedAt;
  const providers = (scope === 'ph' ? rq.data?.providers : gq.data?.providers) ?? [];

  const hourly = win === '24h';
  const series = useMemo(() => {
    // The window ends at the feed's fetch time, so the buckets match the data shown.
    const now = fetchedAt ? Date.parse(fetchedAt) : 0;
    if (!now) return [];
    const start = now - WINDOWS[win].ms;
    const keys: string[] = [];
    const stepMs = hourly ? 3_600_000 : 86_400_000;
    for (let t = start; t <= now + stepMs; t += stepMs) {
      const k = bucketOf(Math.min(t, now), tz, hourly);
      if (keys.at(-1) !== k) keys.push(k);
    }
    const counts = new Map(keys.map((k) => [k, 0]));
    for (const e of quakes) {
      const k = bucketOf(Date.parse(e.observedAt), tz, hourly);
      if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
    }
    const first = keys[0];
    const last = keys.at(-1);
    return keys.map((k) => ({
      key: k,
      label: hourly ? k.slice(11) : k.slice(5),
      value: counts.get(k)!,
      note: k === first ? 'partial (window start)' : k === last ? 'partial (in progress)' : undefined,
    }));
  }, [quakes, win, tz, hourly, fetchedAt]);

  const magRows = useMemo(
    () => MAG_CLASSES.map(([label, lo, hi]) => [label, quakes.filter((e) => e.magnitude != null && e.magnitude >= lo && e.magnitude < hi).length] as const),
    [quakes],
  );
  const noMag = quakes.filter((e) => e.magnitude == null).length;
  const eonetRows = useMemo(
    () =>
      EONET_CATS.map(([id, label]) => [label, scope === 'ph' ? (rq.data ? rq.events.filter((e) => e.category === id).length : null) : (gc.data?.[id] ?? null)] as const),
    [scope, rq.data, rq.events, gc.data],
  );

  const exportCsv = () =>
    downloadCsv(
      `terra-earthquake-counts-${scope}-${win}-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv([`${hourly ? 'hour' : 'day'}_${tzName.toLowerCase()}`, 'earthquakes', 'note'], series.map((s) => [s.key, s.value, s.note ?? ''])),
    );

  const feedNote = WINDOWS[win].note;

  return (
    <>
      <div className="filters" role="group" aria-label="Filters">
        <div className="seg small" role="radiogroup" aria-label="Region">
          <button role="radio" aria-checked={scope === 'global'} className={scope === 'global' ? 'on' : ''} onClick={() => setScope('global')}>Global</button>
          <button role="radio" aria-checked={scope === 'ph'} className={scope === 'ph' ? 'on' : ''} onClick={() => setScope('ph')}>Philippines (PAR)</button>
        </div>
        <div className="seg small" role="radiogroup" aria-label="Time window">
          {(Object.keys(WINDOWS) as TimeWindow[]).map((w) => (
            <button key={w} role="radio" aria-checked={win === w} className={win === w ? 'on' : ''} onClick={() => setWin(w)}>{WINDOWS[w].label}</button>
          ))}
        </div>
        <span className="fine">{fetchedAt ? `Updated ${fmtAgo(fetchedAt)}` : failed ? 'Feed unavailable' : 'Loading…'}</span>
      </div>

      <h2 id="counts">Event counts</h2>
      <p className="fine">
        Counts of catalogued events, not a measure of hazard or risk. They depend on how many sensors cover an area and on each feed&apos;s magnitude threshold, so a rise in counts does not on its own mean more activity.
        {feedNote ? ` ${feedNote}.` : ''} USGS global coverage is incomplete below about M4.5 outside well-instrumented regions.
      </p>
      {failed && <p className="note bad" role="status">Earthquake feed unavailable. No counts are shown rather than guessed.</p>}
      {providers.filter((p) => !p.ok || p.stale).map((p) => (
        <p key={p.provider} className="note warn" role="status">{p.provider.toUpperCase()}: {p.stale ? 'showing the last good copy' : 'unavailable'}{p.fetchedAt ? ` from ${fmtAgo(p.fetchedAt)}` : ''}.</p>
      ))}

      {/* Space is reserved while loading so nothing below jumps when the data arrives (CLS ≤ 0.1). */}
      <div className="counts-block" aria-busy={!loaded && !failed}>
      {!loaded && !failed && <p className="fine">Loading event counts…</p>}
      {loaded && (
        <>
          <h3 className="h3">
            Earthquakes per {hourly ? 'hour' : 'day'} ({tzName}) · {quakes.length.toLocaleString()} total{scope === 'ph' ? ' inside the PAR' : ''}
          </h3>
          <Bars data={series} label={`Earthquakes per ${hourly ? 'hour' : 'day'}, ${scope === 'ph' ? 'Philippine Area of Responsibility' : 'global'}, last ${WINDOWS[win].label}`} format={(v) => String(Math.round(v))} integer />
          <p className="fine">The first and last bars cover part of a {hourly ? 'hour' : 'day'}. <button className="btn small" onClick={exportCsv}>Download CSV</button></p>

          <div className="two-col">
            <div className="table-wrap">
              <table>
                <caption>Earthquakes by magnitude</caption>
                <thead><tr><th scope="col">Class</th><th scope="col">Count</th></tr></thead>
                <tbody>
                  {magRows.map(([l, n]) => <tr key={l}><th scope="row">{l}</th><td className="num">{n.toLocaleString()}</td></tr>)}
                  {noMag > 0 && <tr><th scope="row">No magnitude</th><td className="num">{noMag}</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="table-wrap">
              <table>
                <caption>NASA EONET events active in the window</caption>
                <thead><tr><th scope="col">Category</th><th scope="col">Events</th></tr></thead>
                <tbody>
                  {eonetRows.map(([l, n]) => <tr key={l}><th scope="row">{l}</th><td className="num">{n == null ? '—' : n.toLocaleString()}</td></tr>)}
                </tbody>
              </table>
              {scope === 'global' && gc.isError && <p className="fine warn-text">EONET counts unavailable.</p>}
            </div>
          </div>
          <details className="data-table">
            <summary>Earthquakes per {hourly ? 'hour' : 'day'} as a table</summary>
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">{hourly ? 'Hour' : 'Day'} ({tzName})</th><th scope="col">Earthquakes</th></tr></thead>
                <tbody>{series.map((s) => <tr key={s.key}><th scope="row" className="num">{s.key}{s.note ? ` (${s.note})` : ''}</th><td className="num">{s.value}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}

      </div>

      <h2 id="climate">Climate anomalies</h2>
      <p className="fine">
        ERA5 reanalysis for the Philippine region, compared with 1991–2020. This view covers the Philippine region only; TERRA has not computed a global series.
      </p>
      <ClimatePanel variant="full" />
    </>
  );
}
