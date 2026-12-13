'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { Bars } from '@/components/charts/Bars';
import { fmtYm, signed, useClimate, type ClimateProduct } from '@/lib/climate';
import { downloadCsv, toCsv } from '@/lib/csv';

const WARM = '#E5704F';
const COOL = '#5B9BEA';
const DRY = '#C98E45';

function exportMonthly(c: ClimateProduct) {
  downloadCsv(
    'terra-era5-philippine-region-monthly.csv',
    toCsv(
      ['month', 't_mean_c', 't_clim_1991_2020_c', 't_anomaly_c', 'precip_mm', 'precip_clim_mm', 'precip_anomaly_mm', 'precip_pct_of_normal'],
      c.region.monthly.map((m) => [m.ym, m.t, m.tClim, m.tAnom, m.p, m.pClim, m.pAnom, m.pPct]),
    ),
  );
}

export function ClimatePanel({ variant }: { variant: 'full' | 'compact' }) {
  const q = useClimate('ph');
  const c = q.data;
  const annual = useMemo(() => c?.region.annual.map((a) => ({ key: String(a.year), label: String(a.year), value: a.tAnom })) ?? [], [c]);
  const monthly = useMemo(() => c?.region.monthly.slice(-36).map((m) => ({ key: m.ym, label: fmtYm(m.ym).replace(' 20', " '"), value: m.tAnom })) ?? [], [c]);
  const rain = useMemo(() => c?.region.annual.map((a) => ({ key: String(a.year), label: String(a.year), value: a.pPct })) ?? [], [c]);

  if (q.isError) return <p className="note bad" role="status">Climate data could not be loaded ({String(q.error.message)}).</p>;
  if (!c) return <div className={`climate-slot ${variant}`} aria-busy><p className="fine">Loading climate data…</p></div>;
  const r = c.region;
  const last = r.monthly[r.monthly.length - 1];
  const warmest = r.warmestYears[0];

  return (
    <div className="climate">
      <div className="tiles">
        <div className="card tile">
          <p className="card-title">Temperature trend</p>
          <p className="tile-n num">{signed(r.trend.perDecadeC, 2)} °C<span className="tile-u">/decade</span></p>
          <p className="fine">±{r.trend.stdErrPerDecadeC?.toFixed(2)} (1 s.e.) · {r.trend.from}–{r.trend.to} · linear fit, descriptive only</p>
        </div>
        <div className="card tile">
          <p className="card-title">Warmest year</p>
          <p className="tile-n num">{warmest.year}</p>
          <p className="fine">{signed(warmest.tAnom, 2, ' °C')} vs {c.meta.baseline}</p>
        </div>
        {r.yearToDate && (
          <div className="card tile">
            <p className="card-title">{r.yearToDate.year} so far</p>
            <p className="tile-n num">{signed(r.yearToDate.tAnom, 2, ' °C')}</p>
            <p className="fine">Jan–{fmtYm(last.ym).slice(0, 3)} ({r.yearToDate.months} months) · rain {r.yearToDate.pPct?.toFixed(0)}% of normal</p>
          </div>
        )}
        <div className="card tile">
          <p className="card-title">{fmtYm(last.ym)}</p>
          <p className="tile-n num">{signed(last.tAnom, 2, ' °C')}</p>
          <p className="fine">{last.t?.toFixed(1)} °C mean · rain {last.pPct?.toFixed(0)}% of normal ({last.p?.toFixed(0)} mm)</p>
        </div>
      </div>

      <h3 className="h3">Annual temperature anomaly, Philippine region</h3>
      <Bars
        data={annual}
        label={`Annual mean 2 m temperature anomaly for the Philippine region, ${annual[0]?.label}–${annual.at(-1)?.label}, relative to ${c.meta.baseline}`}
        format={(v) => signed(v, 2, '°')}
        diverging={{ pos: WARM, neg: COOL, posName: 'Warmer than 1991–2020', negName: 'Cooler than 1991–2020' }}
        every={variant === 'compact' ? 5 : 4}
      />

      {variant === 'full' && (
        <>
          <h3 className="h3">Monthly temperature anomaly, last 36 months</h3>
          <Bars data={monthly} label="Monthly 2 m temperature anomaly for the Philippine region, last 36 months" format={(v) => signed(v, 2, '°')} diverging={{ pos: WARM, neg: COOL, posName: 'Warmer than 1991–2020', negName: 'Cooler than 1991–2020' }} every={6} />
          <h3 className="h3">Annual rainfall, % of 1991–2020 normal</h3>
          <Bars data={rain} label="Annual precipitation for the Philippine region as a percentage of the 1991–2020 normal" format={(v) => `${v.toFixed(0)}%`} diverging={{ base: 100, pos: COOL, neg: DRY, posName: 'Wetter than normal', negName: 'Drier than normal' }} every={4} />
        </>
      )}

      {c.cities && (
        <>
          <h3 className="h3">Cities (nearest ERA5 cell)</h3>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">Temperature and rainfall anomalies at the ERA5 grid cells nearest eight Philippine cities</caption>
              <thead>
                <tr>
                  <th scope="col">City</th>
                  <th scope="col">ERA5 cell</th>
                  <th scope="col">Last 12 months</th>
                  <th scope="col">{fmtYm(c.cities[0].latest.ym)}</th>
                  <th scope="col">Rain, 12 months</th>
                </tr>
              </thead>
              <tbody>
                {c.cities.map((ct) => (
                  <tr key={ct.id}>
                    <th scope="row">{ct.name}</th>
                    <td className="num">{ct.gridLat.toFixed(2)}°N {ct.gridLon.toFixed(2)}°E{ct.elevationM != null ? ` · ${Math.round(ct.elevationM)} m` : ''}</td>
                    <td className="num">{signed(ct.last12.tAnom, 2, ' °C')}</td>
                    <td className="num">{signed(ct.latest.tAnom, 2, ' °C')}</td>
                    <td className="num">{ct.last12.pPct != null ? `${ct.last12.pPct.toFixed(0)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details className="data-table">
        <summary>Annual values as a table</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th scope="col">Year</th><th scope="col">Temperature anomaly</th><th scope="col">Rainfall (mm)</th><th scope="col">% of normal</th></tr>
            </thead>
            <tbody>
              {[...r.annual, ...(r.yearToDate ? [r.yearToDate] : [])].map((a) => (
                <tr key={a.year}>
                  <th scope="row" className="num">{a.year}{a.months < 12 ? ` (${a.months} mo)` : ''}</th>
                  <td className="num">{signed(a.tAnom, 2, ' °C')}</td>
                  <td className="num">{a.pTotal?.toFixed(0) ?? '—'}</td>
                  <td className="num">{a.pPct != null ? `${a.pPct.toFixed(0)}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <div className="src-note fine">
        <p>
          <strong>Source:</strong> {c.meta.dataset}, accessed through the <a href={c.meta.accessUrl} target="_blank" rel="noopener noreferrer">Open-Meteo Historical Weather API</a> ({c.meta.licence}).
          {' '}{c.meta.samplePoints} ERA5 cells on a 2.5° grid over 5–20°N, 117.5–127.5°E (land and sea), weighted by cos(latitude). Baseline {c.meta.baseline}; {c.meta.period.from} to {c.meta.period.to}; incomplete months are left out, never filled in.
          Computed {c.meta.generated.slice(0, 10)}.
        </p>
        <ul>
          {c.meta.caveats.map((x) => <li key={x}>{x}</li>)}
          <li>A trend in these numbers describes what happened. It does not, on its own, say why.</li>
        </ul>
        <p>
          {variant === 'compact' ? <Link href="/analytics#climate">Monthly and rainfall charts on Analytics →</Link> : null}{' '}
          <button className="btn small" onClick={() => exportMonthly(c)}>Download monthly CSV</button>
        </p>
      </div>
    </div>
  );
}
