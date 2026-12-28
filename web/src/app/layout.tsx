import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@/styles/global.css';

export const metadata: Metadata = {
  title: 'BOL PAISA — The Pocket UPI Soundbox for Indian Counters',
  description:
    'Speak every rupee aloud across PhonePe, Google Pay, Paytm, BHIM & 30+ UPI apps. Zero speaker hardware, 11 Indian languages, live cashier counter sync. Start your 7-day trial at ₹0.',
  openGraph: {
    title: 'BOL PAISA — Acoustic UPI Ledger & Soundbox App',
    description:
      'Turn any counter phone into an instant UPI voice soundbox. Zero hardware fee, zero KYC, live multi-cashier sync.',
    type: 'website',
  },
  icons: {
    icon: [
      { url: '/brand-icon.png', type: 'image/png', sizes: '512x512' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
    apple: '/brand-icon.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#5F259F',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=JetBrains+Mono:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
