import { SiteHeader } from '@/components/site-header';
import { StockDetailShell } from '@/components/stock-detail-shell';
import { api } from '@/lib/api';
import { ogTimeBucket } from '@/lib/og-utils';
import { siteOriginServer } from '@/lib/site-origin';
import { ApiError } from '@stockwars/api-client';
import type { Metadata } from 'next';

export const dynamic = 'force-dynamic';

type PublicStockSummary = {
  ticker: string;
  displayName: string;
  description: string | null;
  creatorUsername: string | null;
  priceCentiCents: string;
  marketCapCents: string;
  holderCount: number;
  change24hBps: number | null;
  status: 'ACTIVE' | 'UNDER_REVIEW' | 'REMOVED' | 'FROZEN' | 'LISTED';
};

async function loadPublic(ticker: string): Promise<PublicStockSummary | null> {
  try {
    return (await api.publicStock(ticker)) as PublicStockSummary;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

function formatPriceForTitle(centiCents: string): string {
  // Mirrors api-client formatPrice but inlined to avoid pulling display
  // helpers into the metadata path. Centi-cents = $/10000.
  const big = BigInt(centiCents);
  const abs = big < 0n ? -big : big;
  if (abs >= 1_000_000n) return `$${(abs / 10_000n).toString()}`;
  if (abs >= 10_000n) {
    const cents = abs / 100n;
    return `$${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, '0')}`;
  }
  return `$0.${abs.toString().padStart(4, '0')}`;
}

function formatBpsAsPct(bps: number): string {
  const pct = bps / 100;
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export async function generateMetadata({
  params,
}: {
  params: { ticker: string };
}): Promise<Metadata> {
  const ticker = params.ticker.toUpperCase();
  const stock = await loadPublic(ticker);
  if (!stock) {
    return {
      title: `$${ticker} not found — Stock Wars`,
      description: 'This stock either does not exist or has been removed from Stock Wars.',
    };
  }
  const price = formatPriceForTitle(stock.priceCentiCents);
  const canonical = `${siteOriginServer()}/s/${encodeURIComponent(ticker)}`;
  // Description includes the 24h move so the link preview text is
  // informative even before the OG image loads. Falls back to a
  // creator/holders line for stocks too young for a 24h baseline.
  const description =
    stock.change24hBps !== null
      ? `${stock.displayName} is ${stock.change24hBps >= 0 ? 'up' : 'down'} ${formatBpsAsPct(stock.change24hBps)} today on Stock Wars — pump it with your friends.`
      : stock.creatorUsername
        ? `${stock.displayName} · Created by @${stock.creatorUsername} · ${stock.holderCount} holders`
        : `${stock.displayName} · ${stock.holderCount} holders`;
  // Cache-bust the OG image via a `?v=` derived from the price
  // PLUS a `&t=` time-bucket. Twitter / iMessage / Discord cache
  // OG images by URL for hours; when either changes (price moves
  // or the minute rolls over), they re-fetch. The data hash
  // covers "data changed", the time bucket covers "data didn't
  // change but the cache thinks the URL is still the same". The
  // colocated route ignores both query params and renders fresh
  // every request (force-dynamic), so the resolved image always
  // reflects current state.
  const ogImage = `${canonical}/opengraph-image?v=${stock.priceCentiCents}&t=${ogTimeBucket()}`;
  return {
    title: `$${ticker} · ${price} on Stock Wars`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `$${ticker} · ${price}`,
      description,
      url: canonical,
      siteName: 'Stock Wars',
      type: 'website',
      images: [
        { url: ogImage, width: 1200, height: 630, alt: `${stock.displayName} on Stock Wars` },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `$${ticker} · ${price}`,
      description,
      images: [ogImage],
    },
  };
}

export default function StockDetailPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase();
  return (
    <main className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="container py-12">
        <StockDetailShell ticker={ticker} />
      </div>
      <footer className="mt-auto border-t border-border">
        <div className="container flex h-14 items-center justify-between text-xs text-brand-textSecondary">
          <span className="font-mono">stockwars.app</span>
          <span>13+ only · play money only</span>
        </div>
      </footer>
    </main>
  );
}
