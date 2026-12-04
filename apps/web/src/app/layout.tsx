import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sessiya',
  description: "Imtihonga tayyorlanish platformasi",
};

// Fonts and theme come from the Figma design in M2.
export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="uz">
      <body>{children}</body>
    </html>
  );
}
