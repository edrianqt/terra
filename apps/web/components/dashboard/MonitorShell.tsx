import { Header } from './Header';
import { LAYERS } from '@/lib/layers';

/** Static, prerendered shell shown before the browser-only monitor hydrates (and to crawlers). */
export function MonitorShell({ view = 'Global monitor', current = '/monitor' }: { view?: string; current?: string } = {}) {
  return (
    <div className="app">
      <Header view={view} current={current} status={<span className="tag">Connecting…</span>} />
      <aside className="panel rail" aria-label="Data layers">
        <div className="rail-inner">
          <h2 className="panel-label">Data layers</h2>
          <ul className="layer-list">
            {LAYERS.map((l) => (
              <li key={l.id}>
                <span className={`layer-btn${l.id === 'earthquakes' ? ' on' : ''}`}>
                  <span className="dot" aria-hidden />
                  <span className="layer-name">{l.label}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="stage">
        <div className="globe-msg">Loading live earthquakes and natural events…</div>
        <noscript>
          <p className="globe-msg">TERRA needs JavaScript and WebGL to draw the globe. Sources: USGS Earthquake Hazards Program, NASA EONET, NASA GIBS.</p>
        </noscript>
      </main>
      <aside className="panel inspector" aria-label="Inspector">
        <div className="inspector-inner">
          <h2 className="panel-label">Inspector</h2>
          {['Selected layer', 'Observation time', 'Source / quality', 'Event details'].map((t) => (
            <section key={t} className="card">
              <h3 className="card-title">{t}</h3>
              <p className="fine">—</p>
            </section>
          ))}
        </div>
      </aside>
      <footer className="panel timeline-bar">
        <div className="timeline">
          <span className="play" aria-hidden>▶</span>
          <span className="tl-label">UTC timeline</span>
        </div>
      </footer>
    </div>
  );
}
