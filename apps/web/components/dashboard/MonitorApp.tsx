'use client';
import { use, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'react-dom';
import dynamic from 'next/dynamic';
import { Header } from './Header';
import { Boundary } from '@/components/Boundary';
import { LayerRail } from './LayerRail';
import { Inspector } from './Inspector';
import { EventList } from './EventList';
import { Timeline } from '@/components/timeline/Timeline';
import { useEventsQuery, useVisibleEvents } from '@/lib/useEvents';
import { useUrlState } from '@/lib/urlState';
import { useFires, useGfs, usePrecipDate } from '@/lib/useWeather';
import { useCyclones, useSatellites } from '@/lib/useTracks';
import { SatelliteCard, SatelliteList } from './Satellites';
import { StormCard, StormList } from './Storms';
import { useTerra } from '@/stores/terra';
import { WINDOWS, layerById, layerForCategory, type LayerId } from '@/lib/layers';
import { mergeQueries } from '@/lib/mergeQueries';
import { fmtAgo } from '@/lib/format';
import { REGIONS, eventInRegion } from '@/lib/regions';

// Cesium is large: load the globe client-side only, after the shell renders.
const Globe = dynamic(() => import('@/components/globe/Globe').then((m) => m.Globe), {
  ssr: false,
  loading: () => <div className="globe-wrap"><div className="globe-msg">Loading globe…</div></div>,
});

const EMPTY: never[] = [];

export function MonitorApp({ view = 'Global monitor', current = '/monitor', defaultLayers }: { view?: string; current?: string; defaultLayers?: LayerId[] } = {}) {
  // Live data, the current time and the URL only exist in the browser; the server renders <MonitorShell/>.
  use(browser('The monitor reads live feeds, the current time and the shared view from the URL.'));
  useUrlState(defaultLayers);
  const win = useTerra((s) => s.window);
  const active = useTerra((s) => s.active);
  const minMag = useTerra((s) => s.minMag);
  const cursor = useTerra((s) => s.cursor);
  const selectedId = useTerra((s) => s.selectedId);
  const sheet = useTerra((s) => s.sheet);
  const setSheet = useTerra((s) => s.setSheet);
  const drawerOpen = useTerra((s) => s.drawerOpen);
  const setDrawer = useTerra((s) => s.setDrawer);
  const wantEonet = active.some((a) => a !== 'earthquakes' && a !== 'imagery' && layerById[a].categories.length > 0);
  const qq = useEventsQuery(win, 'quakes', active.includes('earthquakes'));
  const qe = useEventsQuery(win, 'eonet', wantEonet);
  const q = useMemo(() => mergeQueries([active.includes('earthquakes') ? qq : null, wantEonet ? qe : null]), [qq, qe, active, wantEonet]);
  // Regional preset: events outside the region's polygon are dropped before every view (globe, list, counts, histogram).
  const regionId = useTerra((s) => s.region);
  const region = regionId ? REGIONS[regionId] : null;
  const data = useMemo(() => (region ? q.data?.data.filter((e) => eventInRegion(region, e)) : q.data?.data), [q.data, region]);
  const visible = useVisibleEvents(data, active, minMag, cursor);
  // During playback the globe animates, but the list keeps the whole window so rows don't jump (QA m3).
  const playing = useTerra((s) => s.playing);
  const windowEvents = useVisibleEvents(data, active, minMag, null);
  const listEvents = playing ? windowEvents : visible;

  // Phase 3: atmosphere + hotspots
  const wx = useTerra((s) => s.wx);
  const weatherOn = active.includes('weather');
  const gfs = useGfs(weatherOn && (wx.wind || wx.temp));
  const precip = usePrecipDate(weatherOn && wx.precip);
  const fires = useFires(active.includes('wildfires'));
  const satsQ = useSatellites(active.includes('satellites'));
  const cycQ = useCyclones(active.includes('cyclones'));
  const satList = useMemo(() => (active.includes('satellites') ? (satsQ.data?.data ?? EMPTY) : EMPTY), [active, satsQ.data]);
  const stormList = useMemo(() => (active.includes('cyclones') ? (cycQ.data?.ibtracs.storms ?? EMPTY) : EMPTY), [active, cycQ.data]);
  const windField = useMemo(() => (weatherOn && wx.wind && gfs.data ? { u: gfs.data.u, v: gfs.data.v } : null), [weatherOn, wx.wind, gfs.data]);
  const weather = useMemo(
    () => ({
      wind: windField,
      temp: weatherOn && wx.temp && gfs.data ? gfs.data.t : null,
      precipDate: weatherOn && wx.precip && precip.data ? precip.data.date : null,
      fires: active.includes('wildfires') && fires.data?.available ? fires.data.data : EMPTY,
      satellites: satList,
      storms: stormList,
    }),
    [windField, weatherOn, wx.temp, wx.precip, gfs.data, precip.data, fires.data, active, satList, stormList],
  );
  const closeRef = useRef<HTMLButtonElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (drawerOpen) {
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
      addEventListener('keydown', onKey);
      wasOpen.current = true;
      return () => removeEventListener('keydown', onKey);
    }
    if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = false;
  }, [drawerOpen, setDrawer]);
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 900px)').matches);
  useEffect(() => {
    const m = matchMedia('(max-width: 900px)');
    const f = () => setNarrow(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  // Sheet handle: tap cycles peek → half → full → peek; vertical drag picks the next state up/down.
  const drag = useRef<{ y: number } | null>(null);
  const dragged = useRef(false);
  const SHEETS = ['peek', 'half', 'full'] as const;
  const sheetIdx = SHEETS.indexOf(sheet);
  const sheetLabel = sheet === 'peek' ? 'Expand panel' : sheet === 'half' ? 'Expand panel to full height' : 'Collapse panel';
  const [imagery, setImagery] = useState<{ ok: boolean; failedTiles: number; date: string | null } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000); // keep "x min ago" labels and the histogram range fresh
    return () => clearInterval(t);
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of data ?? []) {
      if (e.category === 'earthquakes' && minMag > 0 && (e.magnitude ?? -9) < minMag) continue;
      c[e.category] = (c[e.category] ?? 0) + 1;
    }
    return c;
  }, [data, minMag]);

  const visibleByCategory = useMemo(() => {
    const c: Record<string, number> = {};
    for (const e of visible) c[e.category] = (c[e.category] ?? 0) + 1;
    return c;
  }, [visible]);

  const selected = useMemo(() => q.data?.data.find((e) => e.id === selectedId) ?? null, [q.data, selectedId]);
  // A shared link may point to an event that has aged out of the window.
  const missingSelection = !!selectedId && !!q.data && !selected && !/^(sat|trk):/.test(selectedId);

  const histogram = useMemo(() => {
    const bins = 48;
    const h = new Array(bins).fill(0);
    const span = WINDOWS[win].ms;
    const start = now - span;
    const cats = new Set(active);
    for (const e of data ?? []) {
      const l = layerForCategory(e.category);
      if (!l || !cats.has(l)) continue;
      const i = Math.floor(((Date.parse(e.validFrom ?? e.observedAt) - start) / span) * bins);
      if (i >= 0 && i < bins) h[i]++;
    }
    return h;
  }, [data, win, active, now]);

  const providers = q.data?.providers ?? [];
  const anyStale = q.isError || providers.some((p) => p.stale || !p.ok);
  const status = q.isError && !q.data ? (
    <span className="tag bad">Feeds unavailable</span>
  ) : !q.data || (q.isLoading && !q.isError) ? (
    <span className="tag">Connecting…</span>
  ) : (
    <span className={`tag ${anyStale ? 'warn' : 'live'}`} title={providers.map((p) => `${p.provider.toUpperCase()}: ${p.ok ? 'ok' : p.error} · fetched ${p.fetchedAt ?? 'never'}`).join('\n')}>
      <i aria-hidden className="pulse" />
      {anyStale ? 'Degraded' : 'Live'} · updated {fmtAgo(q.data.fetchedAt)}
    </span>
  );

  return (
    <div className="app" data-sheet={sheet} data-drawer={drawerOpen ? 'open' : 'closed'}>
      <a className="skip" href="#ev-h">Skip to event list</a>
      <a className="skip" href="#timeline">Skip to timeline</a>
      <Header view={region ? `Regional monitor · ${region.name}` : view} current={current} status={status} />
      <aside
        className="panel rail"
        aria-label="Data layers and filters"
        id="rail"
        role={narrow && drawerOpen ? 'dialog' : undefined}
        aria-modal={narrow && drawerOpen ? true : undefined}
        inert={narrow && !drawerOpen ? true : undefined}
      >
        <button ref={closeRef} className="drawer-close icon-btn" aria-label="Close layers" onClick={() => setDrawer(false)}>×</button>
        <LayerRail counts={counts} all={data} gfs={gfs} precip={precip} fires={fires.data} satCount={satList.length} />
      </aside>
      <main className="stage" aria-label="Globe">
        <Globe events={visible} onImagery={setImagery} weather={weather} />
        <button ref={fabRef} className="layers-fab btn" aria-controls="rail" aria-expanded={drawerOpen} onClick={() => setDrawer(true)}>Layers</button>
        <div className="stage-notes" aria-live="polite">
          {region && (
            <p className="note region-note">
              Region: <strong>{region.areaName}</strong> · event times in {region.tzLabel} (UTC+8) · timeline in UTC ·{' '}
              <button className="linkish" onClick={() => useTerra.getState().setRegion(null)}>Show whole globe</button>
            </p>
          )}
          {q.data?.warnings.filter((w) => w.code !== 'non-earthquake-excluded').map((w) => (
            <p key={w.code + w.provider} className={`note ${w.code === 'stale' || w.code === 'unavailable' ? 'warn' : ''}`}>
              {w.provider.toUpperCase()}: {w.message}
            </p>
          ))}
          {q.isError && q.data && <p className="note warn">Refresh failed ({String(q.error.message)}). Showing the last successful update from {fmtAgo(q.data.fetchedAt)}.</p>}
          {imagery && !imagery.ok && <p className="note warn">Imagery tiles failed to load ({imagery.failedTiles}). Showing the plain globe; event data is unaffected.</p>}
          {missingSelection && <p className="note">The shared event is outside the current time window.</p>}
        </div>
        <p className="disclaimer">Informational visualization, not an official warning system. For emergencies, follow your national agency.</p>
      </main>
      <aside className="panel inspector" aria-label="Inspector and event list">
        <button
          className="sheet-handle"
          aria-label={sheetLabel}
          aria-expanded={sheet !== 'peek'}
          onPointerDown={(e) => {
            drag.current = { y: e.clientY };
            e.currentTarget.setPointerCapture?.(e.pointerId);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d) return;
            const dy = e.clientY - d.y;
            if (Math.abs(dy) > 24) {
              dragged.current = true; // swallow the click that follows a drag
              setSheet(SHEETS[Math.max(0, Math.min(2, sheetIdx + (dy < 0 ? 1 : -1)))]);
            }
          }}
          onClick={() => {
            if (dragged.current) {
              dragged.current = false;
              return;
            }
            setSheet(SHEETS[(sheetIdx + 1) % 3]);
          }}
        >
          <span />
        </button>
        <Boundary label="Inspector" resetKey={selectedId}>
          {selectedId?.startsWith('sat:') ? (
            <SatelliteCard id={selectedId} payload={satsQ.data} />
          ) : selectedId?.startsWith('trk:') ? (
            <StormCard id={selectedId} payload={cycQ.data} />
          ) : (
            <Inspector selected={selected} providers={providers} visibleByCategory={visibleByCategory} gfs={gfs.data ?? null} />
          )}
        </Boundary>
        {active.includes('satellites') && (
          <Boundary label="Satellite list">
            <SatelliteList q={satsQ} />
          </Boundary>
        )}
        {active.includes('cyclones') && (
          <Boundary label="Cyclone tracks">
            <StormList q={cycQ} />
          </Boundary>
        )}
        <Boundary label="Event list">
          <EventList events={listEvents} />
        </Boundary>
      </aside>
      <footer className="panel timeline-bar">
        <Timeline histogram={histogram} />
      </footer>
      {drawerOpen && <div className="scrim" onClick={() => setDrawer(false)} aria-hidden />}
    </div>
  );
}
