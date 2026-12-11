import { Pending } from '@/components/pages/Pending';
export const metadata = { title: 'Satellites' };
export default function Page() {
  return <Pending view="Satellite orbital tracker" current="/satellites" phase={4} what="Selected spacecraft (ISS and Earth-observation satellites) propagated with SGP4 from dated CelesTrak orbital elements: calculated positions, not live telemetry." needs="None. CelesTrak GP data verified in Phase 0; it must be cached server-side (≤ 1 download per ~2 h update)." />;
}
