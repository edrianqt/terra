import { Landing } from '@/components/landing/Landing';

export const metadata = {
  title: { absolute: 'TERRA — Earth Intelligence' },
  description: 'A live planetary operations room: a holographic globe of real earthquakes, storms, wind and rain from USGS, NASA and NOAA. Click anywhere to dive in.',
};

export default function Home() {
  return <Landing />;
}
