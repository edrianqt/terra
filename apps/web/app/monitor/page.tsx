import { Suspense } from 'react';
import { MonitorApp } from '@/components/dashboard/MonitorApp';
import { MonitorShell } from '@/components/dashboard/MonitorShell';

export const metadata = { title: 'Global monitor', description: 'Live earthquakes, wildfires, cyclones, volcanoes, weather fields and satellites on a 3D globe, with sources and timestamps.' };

export default function Page() {
  return (
    <Suspense fallback={<MonitorShell view="Global monitor" current="/monitor" />}>
      <MonitorApp view="Global monitor" current="/monitor" />
    </Suspense>
  );
}
