'use client';
import { BASES, DEPTH_STOPS, LAYERS, CATEGORY_STYLE, PRECIP_LEGEND, TEMP_STOPS, WIND_STOPS, type BaseImagery } from '@/lib/layers';
import type { UseQueryResult } from '@tanstack/react-query';
import type { FiresPayload, GfsField } from '@/lib/useWeather';
import { fmtAgo, fmtUtc } from '@/lib/format';
import { useTerra } from '@/stores/terra';
import { quakePx } from '@/components/globe/controller';
import type { CanonicalEvent } from '@terra/contracts';

const grad = (stops: { color: string }[]) => `linear-gradient(90deg, ${stops.map((s, i) => `${s.color} ${(i / (stops.length - 1)) * 100}%`).join(',')})`;

export function LayerRail({ counts, all, gfs, precip, fires, satCount = 0 }: { counts: Record<string, number>; all: CanonicalEvent[] | undefined; gfs: UseQueryResult<GfsField>; precip: UseQueryResult<{ date: string; stale: boolean }>; fires: FiresPayload | undefined; satCount?: number }) {
  const wx = useTerra((s) => s.wx);
  const setWx = useTerra((s) => s.setWx);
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
                  {l.unavailable ? (
                    <span className="layer-meta">{l.id === 'climate' ? 'Charts' : `Phase ${l.phase}`}</span>
                  ) : l.id === 'imagery' ? (
                    <span className="layer-meta">{BASES[base].label}</span>
                  ) : l.id === 'satellites' ? (
                    <span className="layer-meta num">{on && satCount ? satCount.toLocaleString() : ''}</span>
                  ) : l.categories.length ? (
                    <span className="layer-meta num">{on ? n.toLocaleString() : ''}</span>
                  ) : null}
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

      {active.includes('weather') && (
        <section aria-labelledby="wx-h" className="rail-sec">
          <h2 id="wx-h" className="panel-label">Weather fields</h2>
          {(['wind', 'temp', 'precip'] as const).map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={wx[k]} onChange={(e) => setWx(k, e.target.checked)} />
              {k === 'wind' ? 'Wind (10 m)' : k === 'temp' ? 'Air temperature (2 m)' : 'Precipitation rate'}
            </label>
          ))}
          {(wx.wind || wx.temp) && (
            <p className="fine" aria-live="polite">
              {gfs.isLoading
                ? 'Loading NOAA GFS…'
                : gfs.isError
                  ? <span className="warn-text">GFS unavailable: {String(gfs.error.message)}. No field is drawn.</span>
                  : gfs.data && (
                      <>
                        GFS run {fmtUtc(gfs.data.header.refTime).slice(0, 16)}Z +{gfs.data.header.forecastHours} h · valid <span className="num">{fmtUtc(gfs.data.header.validTime).slice(5, 16)}Z</span> ({fmtAgo(gfs.data.header.validTime)}). Model forecast, not observations.
                        {gfs.data.stale && <span className="warn-text"> Stale: last good run shown.</span>}
                      </>
                    )}
            </p>
          )}
          {wx.wind && (
            <div className="legend-depth">
              <span className="fine">Wind speed m/s</span>
              <i style={{ background: grad(WIND_STOPS) }} />
              <span className="legend-ticks num">{WIND_STOPS.map((s) => <span key={s.v}>{s.v}{s.v === 20 ? '+' : ''}</span>)}</span>
            </div>
          )}
          {wx.temp && (
            <div className="legend-depth">
              <span className="fine">Temperature °C</span>
              <i style={{ background: grad(TEMP_STOPS) }} />
              <span className="legend-ticks num">{TEMP_STOPS.filter((_, i) => i % 2 === 0).map((s) => <span key={s.v}>{s.v}</span>)}</span>
            </div>
          )}
          {wx.precip && (
            <div className="legend-depth">
              <span className="fine">
                Rain rate {PRECIP_LEGEND.units} · NASA IMERG {precip.data ? <span className="num">{precip.data.date}</span> : precip.isError ? <span className="warn-text">unavailable</span> : '…'} (daily)
              </span>
              <i style={{ background: grad(PRECIP_LEGEND.stops.map((color) => ({ color }))) }} />
              <span className="legend-ticks num"><span>{PRECIP_LEGEND.min}</span><span>{PRECIP_LEGEND.max}</span></span>
            </div>
          )}
          <p className="fine">Tip: click open ground on the globe for conditions at that point.</p>
        </section>
      )}

      {active.includes('wildfires') && fires && (
        <section className="rail-sec" aria-label="Fire hotspots">
          <h2 className="panel-label">Satellite hotspots</h2>
          <p className={`fine ${fires.available ? '' : 'warn-text'}`}>
            {fires.available ? `${fires.data.length.toLocaleString()} VIIRS hotspots (24 h). Thermal anomalies, not confirmed fires.` : fires.reason}
          </p>
        </section>
      )}

      {quakesOn && (
        <section aria-labelledby="mag-h" className="rail-sec">
          <h2 id="mag-h" className="panel-label">
            Min. magnitude <span className="num val">{minMag > 0 ? `M${minMag.toFixed(1)}+` : 'all'}</span>
          </h2>
          <input type="range" min={0} max={7} step={0.5} value={minMag} onChange={(e) => setMinMag(Number(e.target.value))} aria-labelledby="mag-h" aria-valuetext={minMag > 0 ? `magnitude ${minMag} and above` : 'all magnitudes'} />
          <div className="legend" role="group" aria-label="Earthquake legend">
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
