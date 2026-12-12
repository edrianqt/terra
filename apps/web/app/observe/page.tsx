import { Suspense } from 'react';
import { ObserveApp } from '@/components/observe/ObserveApp';
import { Header } from '@/components/dashboard/Header';

export const metadata = {
  title: 'Observation lab',
  description: 'Compare NASA satellite imagery of any place on two dates with a before/after swipe: floods, fire scars, storms and night lights.',
};

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="app">
          <Header view="Observation lab" current="/observe" />
          <main className="stage"><div className="globe-msg">Loading imagery comparison…</div></main>
        </div>
      }
    >
      <ObserveApp />
    </Suspense>
  );
}
