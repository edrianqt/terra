'use client';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GlobeController } from '@/components/globe/controller';
import { useEventsQuery } from '@/lib/useEvents';
import { useEventCounts } from '@/lib/useEventCounts';
import { useGfs, usePrecipDate } from '@/lib/useWeather';
import { useCyclones, useSatellites } from '@/lib/useTracks';
import { globalMean, maxWind, zonalMean } from '@/lib/fieldStats';
import { basinName } from '@/lib/tracksMeta';
import { fmtAgo } from '@/lib/format';

type Feed = { name: string; state: 'live' | 'stale' | 'down' | 'loading'; detail: string };
type Callout = { key: string; lon: number; lat: number; label: string; sub: string; target: string; tone: 'storm' | 'quake' | 'wind' };
type Chip = 'wind' | 'temp' | 'precip' | 'quakes';

const STATE_TEXT: Record<Feed['state'], string> = { live: 'live', stale: 'stale', down: 'unavailable', loading: 'connecting' };
const NAV = [
  ['/monitor', 'Monitor'],
  ['/observe', 'Observe'],
  ['/satellites', 'Satellites'],
  ['/analytics', 'Analytics'],
  ['/philippines', 'Philippines'],
  ['/about', 'About'],
] as const;

function Histogram({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <svg className="lp-hist" viewBox={`0 0 ${values.length * 6} 40`} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.map((v, i) => (
        <rect key={i} x={i * 6 + 0.5} y={40 - (v / max) * 38} width={5} height={(v / max) * 38} rx={1} />
      ))}
    </svg>
  );
}

function ZonalChart({ z }: { z: number[] }) {
  // x = temperature (−40…35 °C), y = latitude (90N top … 90S bottom)
  const pts = z.map((t, j) => `${(((Math.max(-40, Math.min(35, t)) + 40) / 75) * 200).toFixed(1)},${((j / 180) * 80).toFixed(1)}`).join(' ');
  return (
    <svg className="lp-zonal" viewBox="0 0 200 80" role="img" aria-label="Zonal-mean 2 m temperature by latitude, from 90°N (top) to 90°S (bottom)">
      <line x1={(40 / 75) * 200} y1="0" x2={(40 / 75) * 200} y2="80" className="axis" />
      <line x1="0" y1="40" x2="200" y2="40" className="axis" />
      <polyline points={pts} />
      <text x="2" y="9">90°N</text>
      <text x="2" y="78">90°S</text>
      <text x={(40 / 75) * 200 + 3} y="78">0 °C</text>
    </svg>
  );
}

export function Landing() {
  const router = useRouter();
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<GlobeController | null>(null);
  const calloutEls = useRef(new Map<string, HTMLButtonElement>());
  const [ready, setReady] = useState(false);
  const [noGl] = useState(() => typeof document !== 'undefined' && !(document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl')));
  const [diving, setDiving] = useState(false);
  const [chips, setChips] = useState<Record<Chip, boolean>>({ wind: true, temp: false, precip: false, quakes: true });

  const quakes = useEventsQuery('24h', 'quakes', true);
  const eonetCounts = useEventCounts(['wildfires', 'volcanoes', 'seaLakeIce', 'severeStorms'], 7 * 86_400_000);
  const gfs = useGfs(true);
  const precip = usePrecipDate(true);
  const cyc = useCyclones(true);
  const sats = useSatellites(true);

  // ---------- derived real-data summaries ----------
  const q = useMemo(() => {
    const ev = quakes.data?.data ?? [];
    const now = Date.now();
    const hours = new Array(24).fill(0);
    let max = ev[0];
    for (const e of ev) {
      const h = Math.floor((now - Date.parse(e.observedAt)) / 3_600_000);
      if (h >= 0 && h < 24) hours[23 - h]++;
      if ((e.magnitude ?? -9) > (max?.magnitude ?? -9)) max = e;
    }
    return { count: ev.length, max, hours, big: ev.filter((e) => (e.magnitude ?? 0) >= 4.5) };
  }, [quakes.data]);
  const eo = eonetCounts.data ?? {};
  const atmo = useMemo(() => (gfs.data ? { mean: globalMean(gfs.data.t), peak: maxWind(gfs.data.u, gfs.data.v), zonal: zonalMean(gfs.data.t) } : null), [gfs.data]);
  const storms = useMemo(() => cyc.data?.ibtracs.storms ?? [], [cyc.data]);

  const feeds: Feed[] = useMemo(() => {
    const prov = (p: 'usgs' | 'eonet', d: typeof quakes) => {
      const s = d.data?.providers.find((x) => x.provider === p);
      if (d.isLoading) return { state: 'loading' as const, detail: '' };
      if (!s) return { state: 'down' as const, detail: d.isError ? String(d.error?.message) : '' };
      return { state: s.ok && !s.stale ? ('live' as const) : s.fetchedAt ? ('stale' as const) : ('down' as const), detail: s.fetchedAt ? `fetched ${fmtAgo(s.fetchedAt)}` : (s.error ?? '') };
    };
    const ib = cyc.data?.ibtracs;
    const okSats = sats.data?.groups.filter((g) => g.ok).length ?? 0;
    return [
      { name: 'USGS earthquakes', ...prov('usgs', quakes) },
      { name: 'NASA EONET events', state: eonetCounts.isLoading ? 'loading' : eonetCounts.isError ? 'down' : 'live', detail: eonetCounts.isError ? String(eonetCounts.error.message) : '' },
      { name: 'NOAA GFS model', state: gfs.isLoading ? 'loading' : gfs.isError ? 'down' : gfs.data?.stale ? 'stale' : 'live', detail: gfs.data ? `run ${gfs.data.header.refTime.slice(11, 13)}Z +${gfs.data.header.forecastHours} h` : gfs.isError ? String(gfs.error.message) : '' },
      { name: 'NASA IMERG rain', state: precip.isLoading ? 'loading' : precip.isError ? 'down' : 'live', detail: precip.data ? `day ${precip.data.date}` : '' },
      { name: 'NOAA IBTrACS tracks', state: cyc.isLoading ? 'loading' : !ib ? 'down' : ib.ok ? 'live' : ib.fetchedAt ? 'stale' : 'down', detail: ib?.fetchedAt ? `fetched ${fmtAgo(ib.fetchedAt)}` : (ib?.error ?? '') },
      { name: 'CelesTrak orbits', state: sats.isLoading ? 'loading' : sats.isError || okSats === 0 ? 'down' : okSats < 3 ? 'stale' : 'live', detail: sats.isError ? String(sats.error.message).slice(0, 40) : sats.data ? `${sats.data.data.length} objects` : '' },
    ] as Feed[];
  }, [quakes, eonetCounts, gfs, precip, cyc, sats]);
  const live = feeds.filter((f) => f.state === 'live').length;
  const settled = feeds.every((f) => f.state !== 'loading');

  const callouts: Callout[] = useMemo(() => {
    const c: Callout[] = [];
    for (const s of storms) c.push({ key: `trk:${s.sid}`, lon: s.latest.lon, lat: s.latest.lat, label: `Storm track: ${s.name === 'NOT_NAMED' ? 'unnamed' : s.name}`, sub: `${s.latest.windKt ?? '—'} kt · ${basinName(s.basin)}`, target: `/monitor?layers=cyclones,weather&wx=wind&sel=trk:${s.sid}`, tone: 'storm' });
    const m = q.max;
    if (m && m.geometry.type === 'Point') c.push({ key: m.id, lon: m.geometry.coordinates[0], lat: m.geometry.coordinates[1], label: `Strongest quake 24 h: M${m.magnitude?.toFixed(1)}`, sub: String(m.rawMetadata.place ?? ''), target: `/monitor?layers=earthquakes&w=24h&sel=${m.id}`, tone: 'quake' });
    if (atmo && atmo.peak.ms > 25 && !storms.some((s) => Math.abs(s.latest.lat - atmo.peak.lat) < 6 && Math.abs(s.latest.lon - atmo.peak.lon) < 8))
      c.push({ key: 'peakwind', lon: atmo.peak.lon, lat: atmo.peak.lat, label: `Peak 10 m wind: ${atmo.peak.ms.toFixed(0)} m/s`, sub: 'NOAA GFS', target: `/monitor?layers=weather&wx=wind&cam=${atmo.peak.lon},${atmo.peak.lat},5000000`, tone: 'wind' });
    return c;
  }, [storms, q.max, atmo]);

  // Old shared monitor links (/?layers=…) — the server redirect cannot run when / is served as a static
  // asset, so forward them here with the query intact.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (['layers', 'sel', 'cam', 'w', 'minmag', 'base', 'wx'].some((k) => q.has(k))) location.replace(`/monitor${location.search}`);
  }, []);

  // ---------- globe lifecycle ----------
  useEffect(() => {
    if (noGl) return;
    let cancelled = false;
    window.CESIUM_BASE_URL = '/cesium/';
    (async () => {
      try {
        const [C, { GlobeController }] = await Promise.all([import('cesium'), import('@/components/globe/controller')]);
        if (cancelled || !host.current) return;
        const c = new GlobeController(
          C,
          host.current,
          {
            onPick: (id, at) => {
              if (id) return dive(id.startsWith('trk:') ? `/monitor?layers=cyclones&sel=${id}` : `/monitor?layers=earthquakes&w=24h&sel=${id}`, null);
              if (at) dive(`/monitor?layers=earthquakes,cyclones,wildfires,volcanoes&w=7d&cam=${at.lon.toFixed(2)},${at.lat.toFixed(2)},3500000`, at);
            },
            onHover: () => {},
            onCamera: () => {},
            onImageryStatus: () => {},
            onContextLost: () => {},
          },
          { base: 'bluemarble', camera: { lon: 110, lat: 8, height: 9_200_000 }, mode: 'landing' },
        );
        ctl.current = c;
        window.__terra = { controller: c };
        c.setAutoRotate(true);
        setReady(true);
      } catch (e) {
        console.error('[TERRA] landing globe failed', e);
      }
    })();
    router.prefetch('/monitor');
    return () => {
      cancelled = true;
      ctl.current?.dispose();
      ctl.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Layers on the hologram follow the chips; each only when its data is present.
  useEffect(() => {
    if (ready) ctl.current?.setWind(chips.wind && gfs.data ? { u: gfs.data.u, v: gfs.data.v } : null);
  }, [ready, chips.wind, gfs.data]);
  useEffect(() => {
    if (ready) void ctl.current?.setTemperature(chips.temp && gfs.data ? gfs.data.t : null, 0.3);
  }, [ready, chips.temp, gfs.data]);
  useEffect(() => {
    if (ready) ctl.current?.setPrecip(chips.precip && precip.data ? precip.data.date : null);
  }, [ready, chips.precip, precip.data]);
  useEffect(() => {
    if (ready) ctl.current?.setEvents(chips.quakes ? q.big : []);
  }, [ready, chips.quakes, q.big]);
  useEffect(() => {
    if (ready) ctl.current?.setStorms(storms);
  }, [ready, storms]);

  // Callouts follow their geographic anchors every frame and hide on the far side.
  useEffect(() => {
    if (!ready) return;
    let raf = 0;
    const loop = () => {
      const c = ctl.current;
      if (c) {
        // Project, then place labels without overlapping each other, the layer chips or the screen edges.
        // All reads happen before any writes (no layout thrash).
        const hostEl = host.current;
        const hr = hostEl?.getBoundingClientRect();
        const w = hostEl?.clientWidth ?? 0;
        const hh = hostEl?.clientHeight ?? 0;
        const obstacles = hr
          ? [...document.querySelectorAll<HTMLElement>('.lp-chip')].map((ch) => {
              const r = ch.getBoundingClientRect();
              return { l: r.left - hr.left - 4, r: r.right - hr.left + 4, t: r.top - hr.top - 4, b: r.bottom - hr.top + 4 };
            })
          : [];
        const placed: Array<{ el: HTMLButtonElement; x: number; y: number; bw: number; bh: number }> = [];
        const hidden: HTMLButtonElement[] = [];
        for (const co of callouts) {
          const el = calloutEls.current.get(co.key);
          if (!el) continue;
          const p = c.project(co.lon, co.lat);
          if (!p) {
            hidden.push(el);
            continue;
          }
          placed.push({ el, x: p.x, y: p.y, bw: el.offsetWidth || 160, bh: el.offsetHeight || 32 });
        }
        placed.sort((a, b) => a.y - b.y);
        const boxes = [...obstacles];
        for (const p of placed) {
          const { bw, bh } = p;
          // Prefer the side with room; a label that fits on neither side is hidden rather than clipped.
          let flip = p.x > w * 0.58;
          if (!flip && p.x - 9 + bw > w - 4) flip = true;
          if (flip && p.x + 9 - bw < 4) flip = p.x - 9 + bw > w - 4 ? flip : false;
          const l = flip ? p.x + 9 - bw : p.x - 9;
          let t = p.y - 14;
          let ok = l >= 4 && l + bw <= w - 4;
          for (let guard = 0; ok && guard < 6; guard++) {
            const hit = boxes.find((o) => l < o.r && l + bw > o.l && t < o.b && t + bh > o.t);
            if (!hit) break;
            t = hit.b + 4;
            if (guard === 5) ok = false;
          }
          if (ok && boxes.some((o) => l < o.r && l + bw > o.l && t < o.b && t + bh > o.t)) ok = false;
          if (!ok || t + bh > hh - 4 || t < 0) {
            hidden.push(p.el);
            continue;
          }
          boxes.push({ l, r: l + bw, t, b: t + bh });
          p.el.dataset.vis = '1';
          p.el.tabIndex = 0;
          p.el.removeAttribute('aria-hidden');
          p.el.dataset.flip = flip ? '1' : '0';
          p.el.style.setProperty('--dy', `${t - (p.y - 14)}px`);
          p.el.style.transform = `translate(${p.x}px, ${p.y}px)${flip ? ' translateX(-100%)' : ''}`;
        }
        // Hidden labels leave the tab order too: focus must never land on something invisible (WCAG 2.4.7 / 2.4.11).
        for (const el of hidden) {
          el.dataset.vis = '0';
          el.tabIndex = -1;
          el.setAttribute('aria-hidden', 'true');
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [ready, callouts]);

  function dive(url: string, at: { lon: number; lat: number } | null) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return router.push(url);
    setDiving(true);
    ctl.current?.setAutoRotate(false);
    if (at) ctl.current?.flyToView({ lon: at.lon, lat: at.lat, height: 3_500_000 });
    setTimeout(() => router.push(url), 1100);
  }

  const toggle = (k: Chip) => setChips((s) => ({ ...s, [k]: !s[k] }));
  const chipDefs: Array<{ k: Chip; label: string; sub: string; pos: string }> = [
    { k: 'wind', label: 'Wind flow', sub: 'GFS 10 m', pos: 'tl' },
    { k: 'quakes', label: 'Earthquakes', sub: 'M4.5+ · 24 h', pos: 'tr' },
    { k: 'precip', label: 'Global precipitation', sub: precip.data ? `IMERG ${precip.data.date}` : 'IMERG daily', pos: 'bl' },
    { k: 'temp', label: 'Temp gradients', sub: 'GFS 2 m', pos: 'br' },
  ];

  return (
    <div className={`lp${diving ? ' diving' : ''}`}>
      {/* ---------- architecture (decorative) ---------- */}
      <div className="lp-bg" aria-hidden />
      <div className="lp-windows" aria-hidden>
        <svg className="lp-skyline left" viewBox="0 0 300 120" preserveAspectRatio="none"><path d="M0 120V70h18V40h14v30h10V20h16v50h12V55h20v65zM120 120V60h12V30h10v30h14V45h18v75z" /></svg>
        <svg className="lp-skyline right" viewBox="0 0 300 120" preserveAspectRatio="none"><path d="M300 120V50h-16V18h-12v32h-14V35h-18v85zM200 120V65h-14V28h-12v37h-10V48h-22v72z" /></svg>
      </div>
      <div className="lp-balcony left" aria-hidden />
      <div className="lp-balcony right" aria-hidden />
      <div className="lp-floor" aria-hidden>
        <i className="r1" />
        <i className="r2" />
        <i className="r3" />
      </div>
      <div className="lp-beam" aria-hidden />

      {/* ---------- top bar ---------- */}
      <header className="lp-top">
        <Link href="/" className="brand-mark">TERRA.</Link>
        <span className="brand-sep" aria-hidden>/</span>
        <h1 className="lp-title">Earth Intelligence</h1>
        <nav aria-label="Sections" className="lp-nav">
          {NAV.map(([h, l]) => (
            <Link key={h} href={h}>{l}</Link>
          ))}
        </nav>
      </header>

      {/* ---------- ceiling status display ---------- */}
      <section className="lp-ceiling" aria-label="System status">
        <div className="lp-ring" aria-hidden />
        <div className="lp-screen side left">
          <h2>Active events · EONET</h2>
          <p><b className="num">{eo.wildfires?.toLocaleString() ?? '—'}</b> wildfires</p>
          <p><b className="num">{eo.volcanoes ?? '—'}</b> volcanoes</p>
          <p><b className="num">{eo.seaLakeIce ?? '—'}</b> sea / lake ice</p>
        </div>
        <div className="lp-screen main">
          <p className={settled ? (live === feeds.length ? 'ok' : 'warn') : ''}>
            System status: {settled ? (live === feeds.length ? 'all feeds live' : `${live} of ${feeds.length} feeds live`) : 'connecting…'}
          </p>
          <p>Weather model: {gfs.data ? `NOAA GFS 1° · run ${gfs.data.header.refTime.slice(5, 13).replace('T', ' ')}Z +${gfs.data.header.forecastHours} h` : '—'}</p>
          <p>Active tropical cyclones: {cyc.data ? <span className="num">{storms.length}</span> : '—'}{storms.length ? ` (${storms.map((s) => s.name).join(', ')})` : ''}</p>
          <p>Earthquakes · 24 h: {quakes.data ? <span className="num">{q.count}</span> : '—'}{q.max ? ` · max M${q.max.magnitude?.toFixed(1)}` : ''}</p>
        </div>
        <div className="lp-screen side right">
          <h2>Orbital tracking</h2>
          {sats.data && sats.data.data.length ? (
            <p><b className="num">{sats.data.data.length}</b> satellites (SGP4)</p>
          ) : (
            <p className="warn">{sats.isLoading ? 'connecting…' : 'CelesTrak unavailable'}</p>
          )}
          <p className="dim">stations · weather · Earth resources</p>
        </div>
      </section>

      {/* ---------- consoles ---------- */}
      <section className="lp-console l1" aria-labelledby="c-seis">
        <h2 id="c-seis">Seismic activity · 24 h</h2>
        <p className="big num">{quakes.data ? q.count : '—'}<small> events</small></p>
        <Histogram values={q.hours} label="Earthquakes per hour over the last 24 hours" />
        <p className="dim">{q.max ? `Max M${q.max.magnitude?.toFixed(1)} ${q.max.unit ?? ''} · ${String(q.max.rawMetadata.place ?? '')}` : 'USGS'}</p>
      </section>
      <section className="lp-console l2" aria-labelledby="c-feeds">
        <h2 id="c-feeds">Data feeds</h2>
        <ul className="lp-feeds">
          {feeds.map((f) => (
            <li key={f.name} data-state={f.state}>
              <i aria-hidden />
              <span>{f.name}</span>
              <em>{STATE_TEXT[f.state]}</em>
            </li>
          ))}
        </ul>
      </section>
      <section className="lp-console r1" aria-labelledby="c-atmo">
        <h2 id="c-atmo">Atmosphere · NOAA GFS</h2>
        {atmo ? (
          <>
            <p className="big num">{atmo.mean.toFixed(1)}<small> °C global mean 2 m</small></p>
            <ZonalChart z={atmo.zonal} />
            <p className="dim">Peak 10 m wind {atmo.peak.ms.toFixed(0)} m/s near {Math.abs(atmo.peak.lat)}°{atmo.peak.lat >= 0 ? 'N' : 'S'} {Math.abs(atmo.peak.lon)}°{atmo.peak.lon >= 0 ? 'E' : 'W'} (1° grid) · model forecast</p>
          </>
        ) : (
          <p className="dim">{gfs.isError ? `GFS unavailable: ${String(gfs.error.message)}` : 'Loading model fields…'}</p>
        )}
      </section>
      <section className="lp-console r2" aria-labelledby="c-cyc">
        <h2 id="c-cyc">Tropical cyclones</h2>
        {storms.length ? (
          <ul className="lp-storms">
            {storms.map((s) => (
              <li key={s.sid}>
                <Link href={`/monitor?layers=cyclones&sel=trk:${s.sid}`}>
                  <b>{s.name === 'NOT_NAMED' ? 'Unnamed' : s.name}</b> <span className="num">{s.latest.windKt ?? '—'} kt</span>
                  <small>{basinName(s.basin)} · last fix {fmtAgo(s.latest.t)}</small>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dim">{cyc.isLoading ? 'Loading IBTrACS…' : 'No active systems in IBTrACS.'}</p>
        )}
        <p className="dim">{eo.severeStorms ? `${eo.severeStorms} severe-storm events in EONET · ` : ''}IBTrACS best tracks, no forecasts</p>
      </section>

      {/* ---------- hologram ---------- */}
      <main className="lp-holo">
        <div className="lp-globe-ring" aria-hidden />
        <div className="lp-globe">
          <div
            ref={host}
            className="globe-host"
            role="application"
            aria-label="Live hologram globe. Drag to spin. Click anywhere to zoom into that region in the monitor."
          />
          <div className="lp-scan" aria-hidden />
          {noGl && <p className="globe-msg">WebGL is unavailable, so the globe cannot be drawn. <Link href="/monitor">Open the monitor</Link> for the event list.</p>}
          {callouts.map((c) => (
            <button
              key={c.key}
              ref={(el) => {
                if (el) calloutEls.current.set(c.key, el);
                else calloutEls.current.delete(c.key);
              }}
              className={`lp-callout ${c.tone}`}
              data-vis="0"
              onClick={() => dive(c.target, { lon: c.lon, lat: c.lat })}
            >
              <span className="lbl">{c.label}</span>
              <span className="sub">{c.sub}</span>
            </button>
          ))}
        </div>
        {chipDefs.map((c) => (
          <button key={c.k} className={`lp-chip ${c.pos}${chips[c.k] ? ' on' : ''}`} aria-pressed={chips[c.k]} onClick={() => toggle(c.k)}>
            <span>{c.label}</span>
            <small>{c.sub}</small>
          </button>
        ))}
      </main>

      <div className="lp-cta">
        <p>Click the globe to dive into that region · drag to spin</p>
        <Link href="/monitor" className="btn">Open the global monitor →</Link>
      </div>
      <p className="lp-foot">Live public data: USGS · NASA EONET, GIBS, IMERG · NOAA GFS, IBTrACS · CelesTrak. Informational only, not an official warning system.</p>
    </div>
  );
}
