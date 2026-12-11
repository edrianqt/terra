import { Pending } from '@/components/pages/Pending';
export const metadata = { title: 'Observe' };
export default function Page() {
  return <Pending view="Observation lab" current="/observe" phase={5} what="Compare NASA GIBS satellite imagery across dates with a synchronized before/after swipe, to explore flooding, vegetation, fire scars and urban change." needs="None. GIBS WMTS verified in Phase 0 (14/14 target layers available)." />;
}
