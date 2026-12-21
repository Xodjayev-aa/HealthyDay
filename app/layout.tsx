import type { Metadata, Viewport } from 'next';
import './globals.css';
import './ui-polish.css';

export const metadata: Metadata = {
  title: 'HealthyDay — A good day starts with you',
  description: 'A calm daily health, sleep, and schedule companion for your everyday rhythm.',
  applicationName: 'HealthyDay',
  manifest: '/manifest.json',
  icons: {
    icon: '/icons/healthyday.svg',
    apple: '/icons/healthyday-180.png',
  },
  appleWebApp: { capable: true, title: 'HealthyDay', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#f7f8f6',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
