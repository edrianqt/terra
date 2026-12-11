import { Suspense } from 'react';
import { MonitorApp } from '@/components/dashboard/MonitorApp';
import { MonitorShell } from '@/components/dashboard/MonitorShell';

export const metadata = {
  title: 'Satellite orbital tracker',
  description: 'Space stations, weather and Earth-observation satellites, positioned by SGP4 from dated CelesTrak orbital elements.',
};

export default function Page() {
  return (
    <Suspense fallback={<MonitorShell view="Satellite orbital tracker" current="/satellites" />}>
      <MonitorApp view="Satellite orbital tracker" current="/satellites" defaultLayers={['satellites']} />
    </Suspense>
  );
}
