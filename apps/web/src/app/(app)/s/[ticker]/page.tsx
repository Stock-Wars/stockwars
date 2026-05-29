import { StockPageSkeleton } from '@/app/(app)/s/[ticker]/_skeletons/stock-page-skeleton';
import { StockDetailShell } from '@/components/stock-detail-shell';
import { api } from '@/lib/api';
import { siteOriginServer } from '@/lib/site-origin';
import { ApiError } from '@stockwars/api-client';
import type { Metadata } from 'next';
import { Suspense } from 'react';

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
  // og:image is auto-injected by Next from the colocated
  // `opengraph-image.tsx`. Earlier this function manually overrode
  // `openGraph.images` with `${canonical}/opengraph-image?v=…&t=…`,
  // which 404'd link previewers in production: Next builds the OG
  // route at `/{segment}/opengraph-image-<metadata-id>` (the hash
  // suffix is required), and our manual URL omitted that suffix.
  // The result was iMessage / Discord fetching a 404 and falling
  // back to the favicon — exactly the "plain share preview"
  // symptom we were chasing. Letting Next own the og:image URL
  // means the hash is always correct, and `revalidate = 0` on the
  // OG file keeps the rendered content fresh per request.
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
    },
    twitter: {
      card: 'summary_large_image',
      title: `$${ticker} · ${price}`,
      description,
    },
  };
}

export default function StockDetailPage({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase();
  // Suspense boundary so any future RSC streaming on this route
  // (e.g. server-side detail prefetch) shows the same skeleton the
  // client shell shows during its `useEffect` fetch. Today the shell
  // owns all data loading via useEffect, so the Suspense boundary
  // rarely fires — but the structure is in place for the eventual
  // Flavor A refactor without needing to revisit this file.
  return (
    <div className="container py-12">
      <Suspense fallback={<StockPageSkeleton />}>
        <StockDetailShell ticker={ticker} />
      </Suspense>
    </div>
  );
}
