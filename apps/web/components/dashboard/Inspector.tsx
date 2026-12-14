'use client';
import { useQuery } from '@tanstack/react-query';
import type { CanonicalEvent, ProviderStatus } from '@terra/contracts';
import { layerById, layerForCategory } from '@/lib/layers';
import { fmtAgo, fmtCoord, fmtLocal, fmtNum, fmtUtc } from '@/lib/format';
import { REGIONS, fmtRegionTime } from '@/lib/regions';
import { useTerra } from '@/stores/terra';
import { PointCard } from './PointCard';
import type { GfsField } from '@/lib/useWeather';

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card" aria-label={title}>
      <h3 className="card-title">{title}</h3>
      <div className="card-body">{children}</div>
    </section>
  );
}

const anchor = (e: CanonicalEvent): [number, number] => {
  const g = e.geometry;
  const c = g.type === 'Point' ? g.coordinates : g.type === 'LineString' ? g.coordinates[g.coordinates.length - 1] : g.coordinates[0][0];
  return [c[0], c[1]];
};

export function Inspector({ selected, providers, visibleByCategory, gfs }: { selected: CanonicalEvent | null; providers: ProviderStatus[]; visibleByCategory: Record<string, number>; gfs: GfsField | null }) {
  const focus = useTerra((s) => s.focusLayer);
  const regionId = useTerra((s) => s.region);
  const region = regionId ? REGIONS[regionId] : null;
  const select = useTerra((s) => s.select);
  const layer = layerById[selected ? (layerForCategory(selected.category) ?? focus) : focus];
  const isWx = !selected && layer.id === 'weather';
  const prov = isWx ? undefined : providers.find((p) => (selected ? p.provider === selected.provider : layer.categories.includes('earthquakes') ? p.provider === 'usgs' : p.provider === 'eonet'));

  // Details endpoint carries the full observation history (EONET tracks).
  const detail = useQuery<{ data: CanonicalEvent; stale: boolean }>({
    queryKey: ['event', selected?.id],
    queryFn: async ({ signal }) => {
      const r = await fetch(`/api/events/${encodeURIComponent(selected!.id)}`, { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
    enabled: !!selected && selected.provider === 'eonet',
    staleTime: 5 * 60_000,
  });
  const obs = detail.data?.data.observations ?? [];

  return (
    <div className="inspector-inner">
      <h2 className="panel-label">Inspector</h2>
      <PointCard gfs={gfs} />

      <Card title="Selected layer">
        <p className="card-main">{layer.label}</p>
        {layer.unavailable ? (
          <p className="fine warn-text">{layer.unavailable}</p>
        ) : (
          <>
            <p className="fine">{layer.source}</p>
            {layer.categories.length > 0 && <p className="fine num">{layer.categories.reduce((n, c) => n + (visibleByCategory[c] ?? 0), 0).toLocaleString()} shown in this window</p>}
          </>
        )}
      </Card>

      <Card title="Observation time">
        {selected ? (
          <>
            <p className="card-main num">{fmtUtc(selected.observedAt)}</p>
            <p className="fine">
              {fmtAgo(selected.observedAt)} · <span>{region ? fmtRegionTime(selected.observedAt, region) : fmtLocal(selected.observedAt)}</span>
            </p>
            {selected.updatedAt && <p className="fine num">Updated {fmtUtc(selected.updatedAt)}</p>}
            {selected.provider === 'eonet' && <p className="fine">Time of the latest EONET observation, not a forecast.</p>}
          </>
        ) : prov?.sourceUpdatedAt ? (
          <>
            <p className="card-main num">{fmtUtc(prov.sourceUpdatedAt)}</p>
            <p className="fine">{prov.provider === 'usgs' ? 'USGS feed generated' : 'Newest EONET observation'} · {fmtAgo(prov.sourceUpdatedAt)}</p>
          </>
        ) : (
          <p className="fine">Select an event on the globe or in the list.</p>
        )}
      </Card>

      <Card title="Source / quality">
        {selected ? (
          <>
            <p className="card-main">
              {selected.provider.toUpperCase()}{' '}
              {selected.quality && <span className={`badge ${selected.quality === 'reviewed' ? 'ok' : ''}`}>{selected.quality}</span>}
            </p>
            {selected.provider === 'usgs' && selected.quality === 'automatic' && <p className="fine">Automatic solution; may be revised by a seismologist.</p>}
            <ul className="links">
              {selected.sources.map((s) => (
                <li key={s.id}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer">{s.label} ↗</a>
                </li>
              ))}
              {selected.sourceUrl && selected.provider === 'eonet' && (
                <li>
                  <a href={selected.sourceUrl} target="_blank" rel="noopener noreferrer">EONET record (JSON) ↗</a>
                </li>
              )}
            </ul>
          </>
        ) : (
          <>
            <p className="card-main">{layer.attribution}</p>
            {prov && (
              <p className={`fine ${prov.stale || !prov.ok ? 'warn-text' : ''}`}>
                {prov.ok && !prov.stale ? `Fetched ${fmtAgo(prov.fetchedAt!)} · ${layer.refresh}` : prov.stale && prov.fetchedAt ? `Stale: last good fetch ${fmtAgo(prov.fetchedAt)} (${prov.error})` : `Unavailable: ${prov.error}`}
              </p>
            )}
          </>
        )}
      </Card>

      <Card title="Event details">
        {detail.data?.stale && <p className="fine warn-text">Showing cached observation history.</p>}
        {selected ? (
          <>
            <p className="card-main">{selected.title}</p>
            <dl className="kv num">
              {selected.magnitude != null && (
                <>
                  <dt>{selected.category === 'earthquakes' ? 'Magnitude' : 'Magnitude'}</dt>
                  <dd>
                    {selected.category === 'earthquakes' ? `M ${fmtNum(selected.magnitude)}` : selected.magnitude.toLocaleString()} {selected.unit && <span className="muted">{selected.unit}</span>}
                  </dd>
                </>
              )}
              {selected.depthKm != null && (
                <>
                  <dt>Depth</dt>
                  <dd>{fmtNum(selected.depthKm)} km</dd>
                </>
              )}
              <dt>Location</dt>
              <dd>{fmtCoord(...anchor(selected))}</dd>
              {selected.category === 'earthquakes' && selected.rawMetadata.tsunami === 1 && (
                <>
                  <dt>Tsunami flag</dt>
                  <dd>USGS flag set. Check official tsunami centres; TERRA issues no warnings.</dd>
                </>
              )}
              {selected.provider === 'eonet' && (
                <>
                  <dt>Observations</dt>
                  <dd>{detail.isLoading ? '…' : obs.length || '—'}{obs.length > 1 ? ` (since ${obs[0].at.slice(0, 10)})` : ''}</dd>
                </>
              )}
            </dl>
            <button className="btn ghost" onClick={() => select(null)}>Clear selection</button>
          </>
        ) : (
          <p className="fine">No event selected.</p>
        )}
      </Card>
    </div>
  );
}
