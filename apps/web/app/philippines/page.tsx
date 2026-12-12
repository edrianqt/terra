import { Header } from '@/components/dashboard/Header';
import { PhilippinesLive } from '@/components/philippines/PhilippinesLive';
import { PhilippinesClimate } from '@/components/philippines/PhilippinesClimate';
import { PH } from '@/lib/regions';

export const metadata = {
  title: 'Philippines',
  description: 'Earthquakes, tropical cyclones, volcanoes and climate anomalies in the Philippine Area of Responsibility, shown in Philippine Standard Time, with links to PHIVOLCS, PAGASA and HazardHunterPH.',
};

const OFFICIAL = [
  { name: 'PHIVOLCS', role: 'Earthquake information, tsunami advisories and volcano bulletins', url: 'https://www.phivolcs.dost.gov.ph/', extra: { label: 'Latest earthquakes', url: 'https://earthquake.phivolcs.dost.gov.ph/' } },
  { name: 'PAGASA', role: 'Tropical cyclone bulletins, weather forecasts and rainfall warnings', url: 'https://www.pagasa.dost.gov.ph/', extra: { label: 'Tropical cyclone bulletins', url: 'https://www.pagasa.dost.gov.ph/tropical-cyclone/severe-weather-bulletin' } },
  { name: 'HazardHunterPH', role: 'Site hazard assessment (seismic, volcanic, hydro-meteorological) by GeoRiskPH', url: 'https://hazardhunter.georisk.gov.ph/', extra: null },
];

export default function Page() {
  return (
    <div className="page">
      <Header view="Philippines" current="/philippines" status={<span className="tag">PhST · UTC+8</span>} />
      <div className="page-body wide">
        <p className="lead">
          Hazards and climate in the {PH.areaName}: the area PAGASA monitors, bounded by 5°N 115°E, 15°N 115°E, 21°N 120°E, 25°N 120°E, 25°N 135°E and 5°N 135°E
          (<a href={PH.source.url} target="_blank" rel="noopener noreferrer">source</a>). Times are Philippine Standard Time unless marked UTC.
        </p>
        <p className="note">
          <strong>TERRA is not affiliated with PHIVOLCS, PAGASA, DOST or GeoRiskPH and is not a warning service.</strong> The data below comes from USGS, NASA EONET, NOAA IBTrACS and ERA5. For warnings and official figures, follow the agencies linked at the bottom of this page.
        </p>
        <PhilippinesLive />
        <PhilippinesClimate />
        <h2 id="ph-official">Official sources</h2>
        <div className="tiles">
          {OFFICIAL.map((o) => (
            <div className="card tile" key={o.name}>
              <p className="card-title"><a href={o.url} target="_blank" rel="noopener noreferrer">{o.name}</a></p>
              <p className="fine">{o.role}</p>
              {o.extra && <p className="fine"><a href={o.extra.url} target="_blank" rel="noopener noreferrer">{o.extra.label}</a></p>}
            </div>
          ))}
        </div>
        <p className="fine">Links open the agencies&apos; own sites. TERRA does not copy or scrape their portals.</p>
      </div>
    </div>
  );
}
