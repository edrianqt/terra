'use client';
import { BASES, DEPTH_STOPS, LAYERS, CATEGORY_STYLE, type BaseImagery } from '@/lib/layers';
import { useTerra } from '@/stores/terra';
import { quakePx } from '@/components/globe/controller';
import type { CanonicalEvent } from '@terra/contracts';

export function LayerRail({ counts, all }: { counts: Record<string, number>; all: CanonicalEvent[] | undefined }) {
  const active = useTerra((s) => s.active);
  const focus = useTerra((s) => s.focusLayer);
  const toggle = useTerra((s) => s.toggleLayer);
  const setFocus = useTerra((s) => s.setFocus);
  const base = useTerra((s) => s.base);
  const setBase = useTerra((s) => s.setBase);
  const minMag = useTerra((s) => s.minMag);
  const setMinMag = useTerra((s) => s.setMinMag);
  const quakesOn = active.includes('earthquakes');
  const maxMag = all?.reduce((m, e) => (e.category === 'earthquakes' && e.magnitude != null ? Math.max(m, e.magnitude) : m), 0) ?? 0;

  return (
    <div className="rail-inner">
      <section aria-labelledby="dl-h">
        <h2 id="dl-h" className="panel-label">Data layers</h2>
        <ul className="layer-list">
          {LAYERS.map((l) => {
            const on = (active.includes(l.id) || l.id === 'imagery') && !l.unavailable;
            const n = l.categories.reduce((s, c) => s + (counts[c] ?? 0), 0);
            return (
              <li key={l.id}>
                <button
                  className={`layer-btn${on ? ' on' : ''}${focus === l.id ? ' focus' : ''}${l.unavailable ? ' na' : ''}`}
                  aria-pressed={l.unavailable || l.id === 'imagery' ? undefined : on}
                  aria-expanded={l.id === 'imagery' ? focus === 'imagery' : undefined}
                  onClick={() => (l.unavailable || l.id === 'imagery' ? setFocus(l.id) : toggle(l.id))}
                  title={l.unavailable ?? l.source}
                >
                  <span className="dot" aria-hidden />
                  <span className="layer-name">{l.label}</span>
                  {l.unavailable ? <span className="layer-meta">Phase {l.phase}</span> : l.categories.length ? <span className="layer-meta num">{on ? n.toLocaleString() : ''}</span> : <span className="layer-meta">{BASES[base].label}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {focus === 'imagery' && (
        <section aria-labelledby="base-h" className="rail-sec">
          <h2 id="base-h" className="panel-label">Base imagery</h2>
          <div className="seg" role="radiogroup" aria-labelledby="base-h">
            {(Object.keys(BASES) as BaseImagery[]).map((b) => (
              <button key={b} role="radio" aria-checked={base === b} className={base === b ? 'on' : ''} onClick={() => setBase(b)}>
                {BASES[b].label}
              </button>
            ))}
          </div>
          <p className="fine">{BASES[base].note}</p>
        </section>
      )}

      {quakesOn && (
        <section aria-labelledby="mag-h" className="rail-sec">
          <h2 id="mag-h" className="panel-label">
            Min. magnitude <span className="num val">{minMag > 0 ? `M${minMag.toFixed(1)}+` : 'all'}</span>
          </h2>
          <input type="range" min={0} max={7} step={0.5} value={minMag} onChange={(e) => setMinMag(Number(e.target.value))} aria-labelledby="mag-h" aria-valuetext={minMag > 0 ? `magnitude ${minMag} and above` : 'all magnitudes'} />
          <div className="legend" aria-label="Earthquake legend">
            <div className="legend-row">
              {[2, 4, 6].map((m) => (
                <span key={m} className="legend-size">
                  <i style={{ width: quakePx(m), height: quakePx(m) }} />M{m}
                </span>
              ))}
              {maxMag > 0 && <span className="fine num">max M{maxMag.toFixed(1)}</span>}
            </div>
            <div className="legend-depth">
              <span className="fine">Depth km</span>
              <i style={{ background: `linear-gradient(90deg, ${DEPTH_STOPS.map((s, i) => `${s.color} ${(i / (DEPTH_STOPS.length - 1)) * 100}%`).join(',')})` }} />
              <span className="legend-ticks num">{DEPTH_STOPS.map((s) => <span key={s.km}>{s.label}</span>)}</span>
            </div>
          </div>
        </section>
      )}

      {active.some((a) => a !== 'earthquakes' && a !== 'imagery') && (
        <section className="rail-sec" aria-label="Event symbols">
          <h2 className="panel-label">Symbols</h2>
          <ul className="sym-list">
            {LAYERS.filter((l) => active.includes(l.id) && l.categories.length && l.id !== 'earthquakes').map((l) => {
              const st = CATEGORY_STYLE[l.categories[0]];
              return (
                <li key={l.id}>
                  <i className={`sym sym-${st.glyph}`} style={{ color: st.color }} aria-hidden />
                  {l.label}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
