import Link from 'next/link';
import { Header } from '@/components/dashboard/Header';

export function Pending({ view, current, phase, what, needs }: { view: string; current: string; phase: number; what: string; needs?: string }) {
  return (
    <div className="page">
      <Header view={view} current={current} status={<span className="tag">Phase {phase}</span>} />
      <div className="page-body">
        <p className="lead">{what}</p>
        <div className="pending">
          <p style={{ margin: 0 }}>
            <strong>Not available yet.</strong> This module ships in Phase {phase} of the build plan. TERRA does not show placeholder or simulated data in its place.
          </p>
          {needs && <p className="fine">Dependency: {needs}</p>}
          <p className="fine">
            Live now: <Link href="/monitor">Global monitor</Link> (USGS earthquakes, NASA EONET wildfires, cyclones, volcanoes and sea ice). See <Link href="/about">About</Link> for sources and limitations.
          </p>
        </div>
      </div>
    </div>
  );
}
