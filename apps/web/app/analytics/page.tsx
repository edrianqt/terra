import { Header } from '@/components/dashboard/Header';
import { AnalyticsApp } from '@/components/analytics/AnalyticsApp';

export const metadata = {
  title: 'Analytics',
  description: 'Earthquake and natural-event counts for the globe or the Philippine Area of Responsibility, plus ERA5 temperature and rainfall anomalies for the Philippine region, with tables and CSV downloads.',
};

export default function Page() {
  return (
    <div className="page">
      <Header view="Analytics" current="/analytics" />
      <div className="page-body wide">
        <p className="lead">Event counts and climate anomalies, with the numbers behind every chart available as a table or CSV.</p>
        <AnalyticsApp />
      </div>
    </div>
  );
}
