import { Pending } from '@/components/pages/Pending';
export const metadata = { title: 'Philippines' };
export default function Page() {
  return <Pending view="Philippines" current="/philippines" phase={6} what="Regional preset for the Philippines: earthquakes, typhoons, volcanoes and environmental conditions within the PH extent, shown in Philippine Standard Time, with links to PHIVOLCS, PAGASA and HazardHunterPH. TERRA is not affiliated with these agencies." />;
}
