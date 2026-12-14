// Modified by CandleDock contributors. This file differs from its upstream or earlier public version.
import type { Metadata } from 'next';
import banner from '../../../assets/candledock-banner.png';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
export const siteMetadataBase = siteUrl ? new URL(siteUrl) : undefined;
export const socialBanner = siteMetadataBase
  ? { url: new URL(banner.src, siteMetadataBase), width: banner.width, height: banner.height, alt: 'CandleDock' }
  : undefined;

export function pageMeta(_slug: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    openGraph: { title: `${title} · CandleDock`, description, ...(socialBanner && { images: [socialBanner] }), siteName: 'CandleDock', locale: 'ko_KR', type: 'article' },
    twitter: { card: 'summary_large_image', title: `${title} · CandleDock`, description, ...(socialBanner && { images: [socialBanner.url] }) },
  };
}
