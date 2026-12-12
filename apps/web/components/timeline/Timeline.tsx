'use client';
import { useEffect, useRef, useState } from 'react';
import { WINDOWS, type TimeWindow } from '@/lib/layers';
import { fmtUtcShort } from '@/lib/format';
import { useTerra } from '@/stores/terra';

const PLAY_MS = 14_000;

export function Timeline({ histogram }: { histogram: number[] }) {
  const win = useTerra((s) => s.window);
  const setWindow = useTerra((s) => s.setWindow);
  const cursor = useTerra((s) => s.cursor);
  const setCursor = useTerra((s) => s.setCursor);
  const playing = useTerra((s) => s.playing);
  const setPlaying = useTerra((s) => s.setPlaying);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const span = WINDOWS[win].ms;
  const start = now - span;
  const value = cursor ?? now;
  const frac = (value - start) / span;

  // Playback: sweep the cursor from window start to now, then return to live.
  const raf = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let from = useTerra.getState().cursor ?? start;
    if (from >= now - span * 0.01) from = start;
    const t0 = performance.now() - ((from - start) / span) * PLAY_MS;
    const tick = (t: number) => {
      const f = Math.min(1, (t - t0) / PLAY_MS);
      if (f >= 1) {
        setCursor(null);
        setPlaying(false);
        return;
      }
      setCursor(start + f * span);
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const ticks = win === '24h' ? 6 : win === '7d' ? 7 : 6;
  const max = Math.max(1, ...histogram);

  return (
    <div className="timeline" role="group" aria-label="UTC timeline" id="timeline" tabIndex={-1}>
      <button className="play" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause playback' : 'Play events through the time window'}>
        {playing ? '❚❚' : '▶'}
      </button>
      <span className="tl-label">UTC timeline</span>
      <div className="tl-track">
        <div className="tl-hist" aria-hidden>
          {histogram.map((h, i) => (
            <i key={i} style={{ height: `${(h / max) * 100}%`, opacity: (i + 0.5) / histogram.length <= frac ? 0.9 : 0.25 }} />
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round(frac * 1000)}
          onChange={(e) => {
            setPlaying(false);
            const f = Number(e.target.value) / 1000;
            setCursor(f >= 0.999 ? null : start + f * span);
          }}
          aria-label="Time cursor"
          aria-valuetext={cursor ? `Showing events up to ${fmtUtcShort(cursor)}` : 'Live, showing all events in window'}
        />
        <div className="tl-ticks num" aria-hidden>
          {Array.from({ length: ticks + 1 }, (_, i) => (
            <span key={i}>{win === '24h' ? new Date(start + (span * i) / ticks).toISOString().slice(11, 16) : new Date(start + (span * i) / ticks).toISOString().slice(5, 10)}</span>
          ))}
        </div>
      </div>
      <span className={`tl-now num${cursor ? '' : ' live'}`} aria-live="off">
        {cursor ? fmtUtcShort(cursor) : 'LIVE'}
      </span>
      <div className="seg small" role="radiogroup" aria-label="Time window">
        {(Object.keys(WINDOWS) as TimeWindow[]).map((w) => (
          <button key={w} role="radio" aria-checked={win === w} className={win === w ? 'on' : ''} onClick={() => setWindow(w)} title={WINDOWS[w].note ?? undefined}>
            {WINDOWS[w].label}
          </button>
        ))}
      </div>
    </div>
  );
}
