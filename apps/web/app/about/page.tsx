import { Header } from '@/components/dashboard/Header';

export const metadata = { title: 'About · Methodology', description: 'How TERRA collects, validates and displays environmental data, plus sources, licences, freshness and limitations.' };

const SOURCES = [
  { name: 'USGS Earthquake Hazards Program', use: 'Earthquakes (GeoJSON summary feeds)', licence: 'U.S. Public Domain. Credit: U.S. Geological Survey', fresh: 'Polled every 60 s; USGS revises events (automatic → reviewed)', url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php' },
  { name: 'NASA EONET v3', use: 'Wildfires, severe storms, volcanoes, sea & lake ice', licence: 'NASA open data; acknowledge NASA and each upstream source', fresh: 'Polled every 15 min', url: 'https://eonet.gsfc.nasa.gov/docs/v3' },
  { name: 'NASA GIBS', use: 'Base and comparison imagery, IMERG precipitation, coastlines', licence: 'NASA open data. Imagery: NASA GIBS / EOSDIS', fresh: 'Daily UTC mosaics; only dates GIBS lists are requested', url: 'https://www.earthdata.nasa.gov/data/tools/gibs' },
  { name: 'NOAA GFS (NOMADS)', use: '10 m wind and 2 m temperature fields', licence: 'U.S. Government public domain', fresh: 'Latest 1.0° run, cached 1 h; run and valid time shown', url: 'https://nomads.ncep.noaa.gov/' },
  { name: 'Open-Meteo', use: 'Point weather and air quality on click', licence: 'CC BY 4.0; non-commercial free tier', fresh: 'On request, cached 15 min', url: 'https://open-meteo.com/' },
  { name: 'NOAA NCEI IBTrACS', use: 'Active tropical cyclone best tracks', licence: 'NOAA public data; cite Knapp et al. (2010)', fresh: 'Provisional; can lag by days', url: 'https://www.ncei.noaa.gov/products/international-best-track-archive' },
  { name: 'NOAA NHC', use: 'Atlantic / Pacific storm status', licence: 'U.S. Government public domain', fresh: 'Polled every 30 min', url: 'https://www.nhc.noaa.gov/' },
  { name: 'CelesTrak', use: 'Satellite orbital elements (GP / OMM)', licence: 'Free use under the CelesTrak usage policy', fresh: 'At most one download per group per 2 h', url: 'https://celestrak.org/' },
  { name: 'ERA5 (Copernicus C3S / ECMWF) via Open-Meteo', use: 'Philippine-region temperature and rainfall anomalies vs 1991–2020', licence: 'CC BY 4.0. Contains modified Copernicus Climate Change Service information', fresh: 'Precomputed through Nov 2026; ERA5 lags ~5 days', url: 'https://open-meteo.com/en/docs/historical-weather-api' },
  { name: 'PAGASA', use: 'Philippine Area of Responsibility boundary; links only', licence: 'Linked, not copied', fresh: '—', url: 'https://www.pagasa.dost.gov.ph/' },
  { name: 'CesiumJS', use: '3D globe rendering', licence: 'Apache-2.0', fresh: '—', url: 'https://cesium.com/platform/cesiumjs/' },
];

export default function About() {
  return (
    <div className="page">
      <Header view="About" current="/about" />
      <div className="page-body">
        <p className="lead">TERRA is an interactive planetary monitor. It puts public environmental observations on a geographically accurate 3D globe. Every point carries its source, measurement, units and timestamps.</p>
        <p>
          <strong>TERRA is an informational visualization, not an official emergency warning system.</strong> It does not predict earthquakes, route evacuations or issue alerts. For warnings, follow your national agency (in the Philippines: PHIVOLCS for earthquakes, tsunamis and volcanoes; PAGASA for weather and typhoons).
        </p>

        <h2>Sources and licences</h2>
        <div className="table-wrap" role="region" aria-label="Sources and licences" tabIndex={0}>
        <table>
          <thead>
            <tr><th>Source</th><th>Used for</th><th>Licence / attribution</th><th>Freshness</th></tr>
          </thead>
          <tbody>
            {SOURCES.map((s) => (
              <tr key={s.name}>
                <td><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a></td>
                <td>{s.use}</td>
                <td>{s.licence}</td>
                <td>{s.fresh}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        <h2>Method</h2>
        <ul>
          <li>Feeds are fetched server-side, validated against strict schemas, and normalised into one event format: GeoJSON coordinates (longitude, latitude), UTC ISO 8601 timestamps, and the provider&apos;s own units.</li>
          <li>Missing values stay missing. A magnitude, depth or area the provider did not report is shown as &ldquo;—&rdquo;, never as zero.</li>
          <li>Earthquake magnitudes keep their reported type (ml, mb, mww, md…). These scales differ and are not converted. Depth uses the USGS classes: shallow 0–70 km, intermediate 70–300 km, deep over 300 km.</li>
          <li>EONET publishes one record per observation. TERRA groups them into events and keeps the full history. An event counts as active from its first observation until EONET closes it. The time shown is the latest observation.</li>
          <li>Colour is never the only signal: earthquake size scales with magnitude and the value is printed in the list and inspector. Event types use different shapes.</li>
          <li>The orange and red interface colours are styling only. They are not official alert levels.</li>
          <li>If a source fails, TERRA shows the last successful update marked <em>stale</em>, or says the source is unavailable. It never substitutes sample data.</li>
        </ul>

        <h2>Limitations</h2>
        <ul>
          <li>USGS 24-hour and 7-day windows include all magnitudes. The 30-day window uses the USGS M2.5+ feed. Global coverage of small earthquakes is uneven, because station density varies by region.</li>
          <li>Automatic earthquake solutions can change or be deleted after review.</li>
          <li>EONET is a curated catalogue of selected natural events, not a complete inventory. Wildfire entries come from GDACS and IRWIN (mostly the United States), so absence on the map does not mean absence of fire.</li>
          <li>True-colour imagery shows clouds, gaps between satellite passes, and polar night as they really are.</li>
          <li>Weather fields, satellite hotspots, cyclone best tracks, orbits, imagery comparison and climate anomalies are planned for later phases. Until then they are listed as unavailable.</li>
        </ul>

        <h2>Sharing</h2>
        <p>The address bar always holds the current view: layers, time window, magnitude filter, selected event and camera. Copy it to share exactly what you see.</p>

        <h2>Built by</h2>
        <p>
          <a href="https://edrian.dev">Edrian Nathaniel Sangco</a>. Built with Next.js, TypeScript, CesiumJS, Zustand, TanStack Query and Zod.
        </p>
      </div>
    </div>
  );
}
