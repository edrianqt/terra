'use client';
import type { CanonicalEvent } from '@terra/contracts';
import { useMemo, useState } from 'react';
import { CATEGORY_STYLE } from '@/lib/layers';
import { fmtAgo, fmtNum } from '@/lib/format';
import { useTerra } from '@/stores/terra';
import { depthCss } from './depth';
import { REGIONS, fmtRegionTime } from '@/lib/regions';

const PAGE = 100;

export function EventList({ events }: { events: CanonicalEvent[] }) {
  const select = useTerra((s) => s.select);
  const selectedId = useTerra((s) => s.selectedId);
  const regionId = useTerra((s) => s.region);
  const region = regionId ? REGIONS[regionId] : null;
  const [sort, setSort] = useState<'time' | 'mag'>('time');
  const [shown, setShown] = useState(PAGE);
  const sorted = useMemo(() => {
    const a = [...events];
    if (sort === 'mag') a.sort((x, y) => (y.category === 'earthquakes' ? (y.magnitude ?? -9) : -10) - (x.category === 'earthquakes' ? (x.magnitude ?? -9) : -10));
    else a.sort((x, y) => (x.observedAt < y.observedAt ? 1 : -1));
    return a;
  }, [events, sort]);

  return (
    <section className="evlist" aria-labelledby="ev-h">
      <div className="evlist-head">
        <h2 id="ev-h" className="panel-label">
          Events <span className="num muted">{events.length.toLocaleString()}</span>
        </h2>
        <div className="seg small" role="radiogroup" aria-label="Sort events">
          <button role="radio" aria-checked={sort === 'time'} className={sort === 'time' ? 'on' : ''} onClick={() => setSort('time')}>Latest</button>
          <button role="radio" aria-checked={sort === 'mag'} className={sort === 'mag' ? 'on' : ''} onClick={() => setSort('mag')}>Strongest</button>
        </div>
      </div>
      {events.length === 0 ? (
        <p className="fine empty">No events match the current layers, filters and time window.</p>
      ) : (
        <ul className="evlist-ul">
          {sorted.slice(0, shown).map((e) => {
            const st = CATEGORY_STYLE[e.category];
            const isQ = e.category === 'earthquakes';
            return (
              <li key={e.id}>
                <button className={`ev${selectedId === e.id ? ' sel' : ''}`} onClick={() => select(e.id)} aria-current={selectedId === e.id ? 'true' : undefined}>
                  {isQ ? (
                    <span className="ev-mag num" style={{ borderColor: depthCss(e.depthKm) }}>
                      <span className="sr-only">magnitude </span>
                      {fmtNum(e.magnitude)}
                    </span>
                  ) : (
                    <i className={`sym sym-${st?.glyph ?? 'circle'}`} style={{ color: st?.color }} aria-hidden />
                  )}
                  <span className="ev-text">
                    <span className="ev-title">{isQ ? String(e.rawMetadata.place ?? e.title) : e.title}</span>
                    <span className="ev-sub num">
                      {fmtAgo(e.observedAt)}
                      {region ? ` · ${fmtRegionTime(e.observedAt, region, false)}` : ''}
                      {isQ && e.depthKm != null ? ` · ${fmtNum(e.depthKm, 0)} km deep` : ''}
                      {!isQ && e.magnitude != null ? ` · ${e.magnitude.toLocaleString()} ${e.unit ?? ''}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {shown < sorted.length && (
        <button className="btn ghost wide" onClick={() => setShown((n) => n + PAGE)}>
          Show {Math.min(PAGE, sorted.length - shown)} more
        </button>
      )}
    </section>
  );
}
