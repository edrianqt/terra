import { Pending } from '@/components/pages/Pending';
export const metadata = { title: 'Analytics' };
export default function Page() {
  return <Pending view="Analytics" current="/analytics" phase={6} what="Regional event counts, trends and climate anomalies, with accessible tables, source notes and downloadable filtered data." needs="Copernicus Climate Data Store account for ERA5 anomalies." />;
}
