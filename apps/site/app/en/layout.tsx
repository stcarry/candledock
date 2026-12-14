// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { asset } from '../../lib/base';
import { siteMetadataBase, socialBanner } from '../../lib/meta';
import '../globals.css';

const description = 'Open-source charts for investment apps: a full trading chart and lightweight SVG dashboard charts, with your data and your design.';

export const metadata: Metadata = {
  metadataBase: siteMetadataBase,
  title: 'CandleDock — Charts for investment apps',
  description,
  openGraph: {
    title: 'CandleDock',
    description,
    siteName: 'CandleDock',
    locale: 'en_US',
    type: 'website',
    ...(socialBanner && { images: [socialBanner] }),
  },
  twitter: { card: 'summary_large_image', title: 'CandleDock', description, ...(socialBanner && { images: [socialBanner.url] }) },
  alternates: { canonical: asset('/en/'), languages: { ko: asset('/'), en: asset('/en/') } },
};

export const viewport: Viewport = { themeColor: '#0c1827' };

/** English pages have their own root layout so <html lang> is right. */
export default function EnglishLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
