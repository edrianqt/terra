'use client';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { CanonicalEvent } from '@terra/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTerra } from '@/stores/terra';
import type { GlobeController } from './controller';
import { fmtNum } from '@/lib/format';
import { REGIONS } from '@/lib/regions';

declare global {
  interface Window {
    CESIUM_BASE_URL?: string;
    __terra?: { controller: GlobeController | null };
  }
}

type Status = 'loading' | 'ready' | 'no-webgl' | 'context-lost' | 'error';

export type WeatherProps = {
  wind: { u: Float32Array; v: Float32Array } | null;
  temp: Float32Array | null;
  precipDate: string | null;
  fires: Array<{ lon: number; lat: number; frpMW: number | null }>;
  satellites: import('@/lib/server/satellites').TrackedSat[];
  storms: import('@/lib/server/cyclones').Storm[];
};

export function Globe({ events, onImagery, weather }: { events: CanonicalEvent[]; onImagery?: (s: { ok: boolean; failedTiles: number; date: string | null }) => void; weather: WeatherProps }) {
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<GlobeController | null>(null);
  // This component only ever renders in the browser (next/dynamic ssr:false), so WebGL can be probed up front.
  const [status, setStatus] = useState<Status>(() => {
    const probe = document.createElement('canvas');
    return probe.getContext('webgl2') || probe.getContext('webgl') ? 'loading' : 'no-webgl';
  });
  const [tip, setTip] = useState<{ id: string; x: number; y: number } | null>(null);
  const eventsRef = useRef(events);
  const onImageryRef = useRef(onImagery);
  useEffect(() => {
    eventsRef.current = events;
    onImageryRef.current = onImagery;
  });

  // Mount / dispose exactly one viewer.
  useEffect(() => {
    let cancelled = false;
    if (status === 'no-webgl') return;
    window.CESIUM_BASE_URL = '/cesium/';
    (async () => {
      try {
        const [C, { GlobeController }] = await Promise.all([import('cesium'), import('./controller')]);
        if (cancelled || !host.current) return;
        const s = useTerra.getState();
        const c = new GlobeController(
          C,
          host.current,
          {
            onPick: (id, at) => {
              const st = useTerra.getState();
              st.select(id, false);
              // Empty-globe click probes conditions at that point when the Weather layer is on.
              st.setProbe(!id && at && st.active.includes('weather') ? at : null);
            },
            onHover: (id, x, y) => setTip(id ? { id, x, y } : null),
            onCamera: (cam) => useTerra.getState().setCamera(cam),
            onImageryStatus: (st) => onImageryRef.current?.(st),
            onContextLost: () => setStatus('context-lost'),
          },
          { base: s.base, camera: s.camera },
        );
        ctl.current = c;
        window.__terra = { controller: c };
        c.setEvents(eventsRef.current);
        c.setSelected(s.selectedId);
        setStatus('ready');
      } catch (e) {
        console.error('[TERRA] globe init failed', e);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
      ctl.current?.dispose();
      ctl.current = null;
      if (window.__terra) window.__terra.controller = null;
    };
    // Mount once; status only gates the no-WebGL case, which never changes after the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Data → primitives.
  useEffect(() => {
    ctl.current?.setEvents(events);
  }, [events, status]);

  // Weather → layers (each only when its input identity changes).
  useEffect(() => {
    if (status === 'ready') ctl.current?.setWind(weather.wind);
  }, [weather.wind, status]);
  useEffect(() => {
    if (status === 'ready') void ctl.current?.setTemperature(weather.temp);
  }, [weather.temp, status]);
  useEffect(() => {
    if (status === 'ready') ctl.current?.setPrecip(weather.precipDate);
  }, [weather.precipDate, status]);
  useEffect(() => {
    if (status === 'ready') ctl.current?.setFires(weather.fires);
  }, [weather.fires, status]);
  // Satellites: replace the set when elements change; propagate once per second (calculated positions).
  useEffect(() => {
    if (status !== 'ready') return;
    ctl.current?.setSatellites(weather.satellites);
    if (!weather.satellites.length) return;
    const t = setInterval(() => !document.hidden && ctl.current?.tickSatellites(new Date()), 1000);
    return () => clearInterval(t);
  }, [weather.satellites, status]);
  useEffect(() => {
    if (status === 'ready') ctl.current?.setStorms(weather.storms);
  }, [weather.storms, status]);
  const region = useTerra((s) => s.region);
  useEffect(() => {
    if (status === 'ready') ctl.current?.setRegion(region ? REGIONS[region].ring : null);
  }, [region, status]);
  const probe = useTerra((s) => s.probe);
  useEffect(() => {
    if (status === 'ready') ctl.current?.setProbe(probe);
  }, [probe, status]);

  // Store → viewer (base imagery, selection, fly-to).
  useEffect(() => {
    if (status !== 'ready') return;
    let lastBase = useTerra.getState().base;
    let lastSel = useTerra.getState().selectedId;
    let lastFly = useTerra.getState().flyToken;
    if (lastSel && lastFly > 0) ctl.current?.flyTo(lastSel);
    return useTerra.subscribe((s) => {
      const c = ctl.current;
      if (!c) return;
      if (s.base !== lastBase) {
        lastBase = s.base;
        c.setBase(s.base);
      }
      if (s.selectedId !== lastSel) {
        lastSel = s.selectedId;
        c.setSelected(s.selectedId);
      }
      if (s.flyToken !== lastFly) {
        lastFly = s.flyToken;
        if (s.selectedId) c.flyTo(s.selectedId);
      }
    });
  }, [status]);

  const tipEv = tip ? events.find((e) => e.id === tip.id) : null;

  return (
    <div className="globe-wrap">
      <div ref={host} className="globe-host" role="application" aria-label="Interactive 3D globe. Drag to rotate, scroll to zoom. Events are also listed in the event list." />
      {status === 'loading' && <div className="globe-msg" aria-live="polite">Loading globe…</div>}
      {status === 'no-webgl' && (
        <div className="globe-msg" role="alert">
          WebGL is not available in this browser, so the 3D globe cannot be drawn. The event list and inspector still work.
        </div>
      )}
      {status === 'context-lost' && (
        <div className="globe-msg" role="alert">
          The graphics context was lost (GPU reset or low memory). <button className="btn" onClick={() => location.reload()}>Reload globe</button>
        </div>
      )}
      {status === 'error' && <div className="globe-msg" role="alert">The globe failed to initialise. The event list still works.</div>}
      {status === 'ready' && (
        <div className="globe-ctrls" role="group" aria-label="Camera">
          <button className="icon-btn" aria-label="Zoom in" onClick={() => ctl.current?.zoom(0.6)}>+</button>
          <button className="icon-btn" aria-label="Zoom out" onClick={() => ctl.current?.zoom(1.6)}>−</button>
          <button className="icon-btn" aria-label="Reset view" title="Reset view" onClick={() => ctl.current?.flyHome()}>⌂</button>
        </div>
      )}
      {tipEv && tip && (
        <div className="globe-tip" style={{ transform: `translate(${tip.x + 14}px, ${tip.y - 10}px)` }} aria-hidden>
          <strong>{tipEv.category === 'earthquakes' ? `M ${fmtNum(tipEv.magnitude)} ${tipEv.unit ?? ''}` : tipEv.title}</strong>
          {tipEv.category === 'earthquakes' && <span>{String(tipEv.rawMetadata.place ?? '')}</span>}
        </div>
      )}
    </div>
  );
}
