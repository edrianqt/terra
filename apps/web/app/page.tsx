import { Suspense } from 'react';
import { MonitorApp } from '@/components/dashboard/MonitorApp';
import { MonitorShell } from '@/components/dashboard/MonitorShell';

export default function Home() {
  return (
    <Suspense fallback={<MonitorShell />}>
      <MonitorApp />
    </Suspense>
  );
}
