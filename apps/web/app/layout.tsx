import type { Metadata, Viewport } from 'next';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-mono/400.css';
import './globals.css';
import { Providers } from '@/components/Providers';
import { OfflineNotice } from '@/components/OfflineNotice';

export const metadata: Metadata = {
  metadataBase: new URL('https://terra.edrian.dev'),
  title: { default: 'TERRA — Earth Intelligence', template: '%s · TERRA' },
  description: 'One planet. Millions of signals. A live 3D globe of earthquakes and natural events from USGS and NASA, with sources and timestamps for every point.',
  openGraph: { title: 'TERRA — Earth Intelligence', description: 'Live earthquakes and natural events on a 3D globe, with every source and timestamp visible.', url: 'https://terra.edrian.dev', siteName: 'TERRA', type: 'website' },
  authors: [{ name: 'Edrian Nathaniel Sangco', url: 'https://edrian.dev' }],
};
export const viewport: Viewport = { themeColor: '#080E18', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>
        <OfflineNotice />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
