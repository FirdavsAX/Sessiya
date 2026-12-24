import type { Metadata } from 'next';
import { IBM_Plex_Mono, Inter } from 'next/font/google';
import { Suspense } from 'react';
import TelegramControls from './telegram-controls';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: '500', variable: '--font-plex-mono' });

export const metadata: Metadata = {
  title: 'Asosan',
  description: 'Imtihonga tayyorlanish platformasi',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="uz" className={`${inter.variable} ${plexMono.variable}`}>
      <body>
        {children}
        <Suspense fallback={null}>
          <TelegramControls />
        </Suspense>
      </body>
    </html>
  );
}
