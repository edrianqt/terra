'use client';
import { ClimatePanel } from '@/components/climate/ClimatePanel';

export function PhilippinesClimate() {
  return (
    <section aria-labelledby="ph-climate">
      <h2 id="ph-climate">Climate: ERA5 anomalies</h2>
      <ClimatePanel variant="compact" />
    </section>
  );
}
