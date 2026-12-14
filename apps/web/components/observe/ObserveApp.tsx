'use client';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { use, useEffect, useRef, useState } from 'react';
import { browser } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/dashboard/Header';
import type { GlobeController } from '@/components/globe/controller';
import { CameraControls } from '@/components/globe/CameraControls';
import { useNarrow } from '@/lib/useNarrow';
import {
  IMAGERY,
  PRESETS,
  earliestOf,
  imageryById,
  isAvailable,
  latestOf,
  nearestAvailable,
  tileUrl,
  type DomainInterval,
  type Preset,
} from '@/lib/imageryCatalog';

type Side = { layer: string; date: string };
const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(Date.parse(d) + n * DAY);
const todayUtc = () => iso(Date.now());

function useDomains(layer: string) {
  return useQuery<{ intervals: DomainInterval[]; latest: string; stale: boolean }>({
    queryKey: ['domains', layer],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/imagery/domains?layer=${encodeURIComponent(layer)}`, { signal });
      const b = await r.json();
      if (!r.ok) throw new Error(b?.message ?? `HTTP ${r.status}`);
      return b;
    },
    staleTime: 60 * 60_000,
  });
}

/** Latest *complete* day: today's daily mosaic fills in during the UTC day, so prefer yesterday. */
function defaultDate(iv: DomainInterval[]): string | null {
  const latest = latestOf(iv);
  if (!latest) return null;
  const y = addDays(todayUtc(), -1);
  return latest >= todayUtc() && isAvailable(iv, y) ? y : latest;
}

/** Next/previous available step from `date` (daily: skip gaps; annual: interval starts). */
function step(iv: DomainInterval[], date: string, dir: 1 | -1): string | null {
  if (iv.every((i) => i.period === 'P1Y')) {
    const steps = iv.map((i) => i.start).sort();
    return dir > 0 ? (steps.find((s) => s > date) ?? null) : ([...steps].reverse().find((s) => s < date) ?? null);
  }
  let d = date;
  for (let k = 0; k < 400; k++) {
    d = addDays(d, dir);
    if (isAvailable(iv, d)) return d;
    if (d < (earliestOf(iv) ?? d) || d > (latestOf(iv) ?? d)) return null;
  }
  return null;
}

function readUrl(): { left?: Side; right?: Side; split?: number; cam?: { lon: number; lat: number; height: number } } {
  const p = new URLSearchParams(location.search);
  const side = (l: string | null, d: string | null) => (l && imageryById[l] ? { layer: l, date: d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : '' } : undefined);
  const cam = p.get('cam')?.split(',').map(Number);
  const split = Number(p.get('split'));
  return {
    left: side(p.get('l'), p.get('ld')),
    right: side(p.get('r'), p.get('rd')),
    split: Number.isFinite(split) && split > 0 && split < 1 ? split : undefined,
    cam: cam?.length === 3 && cam.every(Number.isFinite) ? { lon: cam[0], lat: cam[1], height: cam[2] } : undefined,
  };
}

function SidePanel({ title, side, setSide, q }: { title: string; side: Side; setSide: (s: Side) => void; q: ReturnType<typeof useDomains> }) {
  const iv = q.data?.intervals ?? [];
  const avail = side.date && iv.length ? isAvailable(iv, side.date) : null;
  const id = title.toLowerCase();
  return (
    <section className="rail-sec obs-side" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`} className="panel-label">{title}</h2>
      <label className="fine" htmlFor={`${id}-layer`}>Imagery</label>
      <select id={`${id}-layer`} className="search" value={side.layer} onChange={(e) => setSide({ layer: e.target.value, date: side.date })}>
        {IMAGERY.map((l) => (
          <option key={l.id} value={l.id}>{l.short}</option>
        ))}
      </select>
      <label className="fine" htmlFor={`${id}-date`}>Date (UTC)</label>
      <div className="date-row">
        <button className="icon-btn" aria-label={`${title}: previous available date`} disabled={!iv.length || !side.date || !step(iv, side.date, -1)} onClick={() => { const d = step(iv, side.date, -1); if (d) setSide({ ...side, date: d }); }}>‹</button>
        <input id={`${id}-date`} className="search num" type="date" value={side.date} min={earliestOf(iv) ?? undefined} max={latestOf(iv) ?? undefined} onChange={(e) => e.target.value && setSide({ ...side, date: e.target.value })} />
        <button className="icon-btn" aria-label={`${title}: next available date`} disabled={!iv.length || !side.date || !step(iv, side.date, 1)} onClick={() => { const d = step(iv, side.date, 1); if (d) setSide({ ...side, date: d }); }}>›</button>
      </div>
      <p className={`fine ${avail === false || q.isError ? 'warn-text' : ''}`} aria-live="polite">
        {q.isLoading
          ? 'Checking available dates…'
          : q.isError
            ? `Date availability unknown: ${String(q.error.message)}`
            : avail === false
              ? `No imagery for ${side.date} in this layer${(() => { const n = nearestAvailable(iv, side.date); return n ? `. Nearest available: ${n}` : ''; })()}.`
              : `Available ${earliestOf(iv)} → ${latestOf(iv)}${iv.length > 1 ? ` (${iv.length} periods, with gaps)` : ''}.`}
      </p>
      {avail === false && nearestAvailable(iv, side.date) && (
        <button className="btn ghost" onClick={() => setSide({ ...side, date: nearestAvailable(iv, side.date)! })}>Use {nearestAvailable(iv, side.date)}</button>
      )}
    </section>
  );
}

export function ObserveApp() {
  use(browser('The observation lab reads the shared view from the URL and draws imagery with WebGL.'));
  const [init] = useState(readUrl);
  const [leftRaw, setLeft] = useState<Side>(init.left ?? { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', date: '' });
  const [rightRaw, setRight] = useState<Side>(init.right ?? { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', date: '' });
  const [split, setSplit] = useState(init.split ?? 0.5);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState({ left: false, right: false });
  const [status, setStatus] = useState<'loading' | 'ready' | 'no-webgl' | 'error'>(() => {
    const c = document.createElement('canvas');
    return c.getContext('webgl2') || c.getContext('webgl') ? 'loading' : 'no-webgl';
  });
  const [drawer, setDrawer] = useState(false);
  // Narrow layouts: the closed drawer is inert (not focusable); the open drawer is a modal dialog (same as /monitor).
  const narrow = useNarrow();
  const closeRef = useRef<HTMLButtonElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (drawer) {
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
      addEventListener('keydown', onKey);
      wasOpen.current = true;
      return () => removeEventListener('keydown', onKey);
    }
    if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = false;
  }, [drawer]);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const ctl = useRef<GlobeController | null>(null);
  const ql = useDomains(leftRaw.layer);
  const qr = useDomains(rightRaw.layer);
  // Empty dates default to the latest complete day (after) and 30 days earlier (before), once availability is known.
  const left: Side = leftRaw.date || !ql.data ? leftRaw : { ...leftRaw, date: addDays(defaultDate(ql.data.intervals) ?? todayUtc(), -30) };
  const right: Side = rightRaw.date || !qr.data ? rightRaw : { ...rightRaw, date: defaultDate(qr.data.intervals) ?? todayUtc() };

  // Globe lifecycle.
  useEffect(() => {
    if (status === 'no-webgl') return;
    let cancelled = false;
    window.CESIUM_BASE_URL = '/cesium/';
    (async () => {
      try {
        const [C, { GlobeController }] = await Promise.all([import('cesium'), import('@/components/globe/controller')]);
        if (cancelled || !host.current) return;
        const c = new GlobeController(C, host.current, { onPick: () => {}, onHover: () => {}, onCamera: () => {}, onImageryStatus: () => {},
          onComparisonFailure: (side, value) => setFailed((prev) => ({ ...prev, [side]: value })),
          onContextLost: () => setStatus('error') }, { base: 'relief', camera: init.cam ?? { lon: PRESETS[0].lon, lat: PRESETS[0].lat, height: 6_000_000 } });
        c.setEvents([]);
        ctl.current = c;
        window.__terra = { controller: c };
        setStatus('ready');
      } catch (e) {
        console.error('[TERRA] observe init failed', e);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
      ctl.current?.dispose();
      ctl.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { layer: lLayer, date: lDate } = left;
  const { layer: rLayer, date: rDate } = right;
  const availL = !!left.date && !!ql.data && isAvailable(ql.data.intervals, left.date);
  const availR = !!right.date && !!qr.data && isAvailable(qr.data.intervals, right.date);

  // Apply sides to the globe, debounced so scrubbing dates doesn't request every intermediate day.
  useEffect(() => {
    if (status !== 'ready') return;
    const t = setTimeout(() => {
      const L = { layer: lLayer, date: lDate };
      const R = { layer: rLayer, date: rDate };
      const spec = (s: Side, ok: boolean) => {
        const d = imageryById[s.layer];
        return ok ? { url: tileUrl(d, s.date), maxLevel: Number(d.matrix.match(/Level(\d+)/)![1]), credit: `NASA GIBS · ${d.short} · ${s.date}` } : null;
      };
      ctl.current?.setCompare(spec(L, availL), spec(R, availR));
    }, 250);
    return () => clearTimeout(t);
  }, [lLayer, lDate, rLayer, rDate, availL, availR, status]);

  useEffect(() => {
    if (status === 'ready') ctl.current?.setSplit(split);
  }, [split, status]);

  // Mirror the view into the URL (shareable).
  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ l: lLayer, ld: lDate, r: rLayer, rd: rDate, split: split.toFixed(3) });
      history.replaceState(history.state, '', `${location.pathname}?${q}`);
    }, 400);
    return () => clearTimeout(t);
  }, [lLayer, lDate, rLayer, rDate, split]);

  // Playback: step the AFTER date forward through available days.
  useEffect(() => {
    if (!playing || !qr.data) return;
    const t = setInterval(() => {
      setRight((s0) => {
        const s = s0.date ? s0 : { ...s0, date: defaultDate(qr.data!.intervals) ?? todayUtc() };
        const n = step(qr.data!.intervals, s.date, 1);
        if (!n || n > (defaultDate(qr.data!.intervals) ?? n)) {
          setPlaying(false);
          return s;
        }
        return { ...s, date: n };
      });
    }, 1400);
    return () => clearInterval(t);
  }, [playing, qr.data]);

  const applyPreset = (p: Preset) => {
    setPlaying(false);
    setLeft(p.left);
    setRight(p.right);
    setSplit(0.5);
    ctl.current?.flyToView(p);
    setDrawer(false);
  };

  // Divider drag.
  const dragging = useRef(false);
  const onPointer = (e: React.PointerEvent) => {
    if (!dragging.current || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    setSplit(Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)));
  };

  const dl = imageryById[left.layer];
  const dr = imageryById[right.layer];
  // 60-day window around the AFTER date, never past the latest complete day.
  const lastDay = qr.data ? (defaultDate(qr.data.intervals) ?? right.date) : right.date;
  const winEnd = right.date ? (addDays(right.date, 30) < lastDay ? addDays(right.date, 30) : lastDay) : '';
  const winStart = winEnd ? addDays(winEnd, -60) : '';
  const tlFrac = right.date && winEnd ? Math.min(1, Math.max(0, (Date.parse(right.date) - Date.parse(winStart)) / (Date.parse(winEnd) - Date.parse(winStart) || 1))) : 1;
  const worldviewBase = `https://worldview.earthdata.nasa.gov/?l=Coastlines_15m,${right.layer}&t=${right.date}`;
  const withView = (a: HTMLAnchorElement) => {
    const b = ctl.current?.viewBBox();
    a.href = b ? `${worldviewBase}&v=${b.map((x) => x.toFixed(2)).join(',')}` : worldviewBase;
  };

  return (
    <div className="app obs" data-drawer={drawer ? 'open' : 'closed'}>
      <Header view="Observation lab" current="/observe" status={<span className="tag">NASA GIBS imagery</span>} />
      <aside
        className="panel rail"
        id="rail"
        aria-label="Comparison controls"
        role={narrow && drawer ? 'dialog' : undefined}
        aria-modal={narrow && drawer ? true : undefined}
        inert={narrow && !drawer ? true : undefined}
      >
        <button ref={closeRef} className="drawer-close icon-btn" aria-label="Close controls" onClick={() => setDrawer(false)}>×</button>
        <div className="rail-inner">
          <SidePanel title="Before" side={left} setSide={setLeft} q={ql} />
          <SidePanel title="After" side={right} setSide={setRight} q={qr} />
          <button className="btn ghost" onClick={() => { setLeft(right); setRight(left); }}>Swap before ↔ after</button>
          <section className="rail-sec" aria-labelledby="pre-h">
            <h2 id="pre-h" className="panel-label">Comparisons</h2>
            <ul className="evlist-ul">
              {PRESETS.map((p) => (
                <li key={p.id}>
                  <button className="ev" onClick={() => applyPreset(p)}>
                    <span className="ev-text">
                      <span className="ev-title">{p.title}</span>
                      <span className="ev-sub num">{p.left.date} → {p.right.date}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </aside>
      <main className="stage" aria-label="Imagery comparison" ref={stage} onPointerMove={onPointer} onPointerUp={() => (dragging.current = false)} onPointerLeave={() => (dragging.current = false)}>
        <div className="globe-wrap">
          <div ref={host} className="globe-host" role="application" aria-label="Globe with before/after imagery. Drag to rotate, scroll to zoom." />
        </div>
        {status === 'loading' && <div className="globe-msg">Loading globe…</div>}
        {status === 'no-webgl' && <div className="globe-msg" role="alert">WebGL is not available, so imagery cannot be drawn. Use the NASA Worldview link in the notes panel to view these layers.</div>}
        {status === 'error' && <div className="globe-msg" role="alert">The globe failed to initialise.</div>}
        {status === 'ready' && <CameraControls ctl={ctl} />}
        {status === 'ready' && <>
        <div className="obs-divider" style={{ left: `${split * 100}%` }} aria-hidden>
          <span className="obs-knob" onPointerDown={(e) => { dragging.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}>⇆</span>
        </div>
        <input className="obs-range" type="range" min={2} max={98} value={Math.round(split * 100)} onChange={(e) => setSplit(Number(e.target.value) / 100)} aria-label="Comparison divider position (percent from left)" />
        </>}
        {status === 'ready' && (failed.left || failed.right) && (
          <div className="obs-failure" role="status">
            {failed.left && failed.right ? 'Before and after' : failed.left ? 'Before' : 'After'} imagery incomplete. Some tiles failed to load.
            <button className="btn" onClick={() => location.reload()}>Reload</button>
          </div>
        )}
        <p className={`obs-label left ${availL ? '' : 'warn'}`}>BEFORE · <span className="lname">{dl.short} · </span><span className="num">{left.date || '…'}</span>{left.date && ql.data && !availL ? ' · no imagery' : ''}</p>
        <p className={`obs-label right ${availR ? '' : 'warn'}`}>AFTER · <span className="lname">{dr.short} · </span><span className="num">{right.date || '…'}</span>{right.date && qr.data && !availR ? ' · no imagery' : ''}</p>
        <button ref={fabRef} className="layers-fab btn" aria-controls="rail" aria-expanded={drawer} onClick={() => setDrawer(true)}>Compare</button>
        <p className="disclaimer">Black wedges are gaps between satellite passes; white is cloud. Dates are UTC days.</p>
      </main>
      <aside className="panel inspector" aria-label="Layer notes">
        <div className="inspector-inner">
          <h2 className="panel-label">Notes</h2>
          {[['Before', dl, left.date], ['After', dr, right.date]].map(([t, d, date]) => {
            const def = d as (typeof IMAGERY)[number];
            return (
              <section key={t as string} className="card" aria-label={`${t} layer`}>
                <h3 className="card-title">{t as string}: {def.short}</h3>
                <p className="fine">{def.description}</p>
                <p className="fine num">Resolution {def.resolution} · {def.cadence} · {date as string}</p>
              </section>
            );
          })}
          <section className="card" aria-label="Source">
            <h3 className="card-title">Source / attribution</h3>
            <p className="fine">Imagery: NASA Global Imagery Browse Services (GIBS), part of NASA EOSDIS. Available dates are read live from each layer&apos;s time domain.</p>
            <ul className="links">
              <li><a href={worldviewBase} target="_blank" rel="noopener noreferrer" onClick={(e) => withView(e.currentTarget)} onAuxClick={(e) => withView(e.currentTarget)}>Open the after view in NASA Worldview ↗</a></li>
            </ul>
          </section>
        </div>
      </aside>
      <footer className="panel timeline-bar">
        <div className="timeline" role="group" aria-label="UTC date timeline (after image)">
          <button className="play" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause' : 'Step the after date forward day by day'} disabled={!qr.data}>{playing ? '❚❚' : '▶'}</button>
          <span className="tl-label">UTC timeline</span>
          <div className="tl-track">
            <input
              type="range"
              min={0}
              max={60}
              value={Math.round(tlFrac * 60)}
              onChange={(e) => setRight({ ...right, date: addDays(winStart, Number(e.target.value)) })}
              aria-label="After date (60-day window)"
              aria-valuetext={right.date}
              disabled={!qr.data}
            />
            <div className="tl-ticks num" aria-hidden>
              {[0, 15, 30, 45, 60].map((d) => <span key={d}>{winStart ? addDays(winStart, d).slice(5) : ''}</span>)}
            </div>
          </div>
          <span className="tl-now num">{right.date}</span>
        </div>
      </footer>
      {drawer && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden />}
    </div>
  );
}
