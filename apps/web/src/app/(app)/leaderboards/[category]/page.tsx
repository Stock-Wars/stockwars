import type { LeaderboardTab } from '@/hooks/use-leaderboard';
import { siteOriginServer } from '@/lib/site-origin';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LeaderboardTabs } from '../leaderboard-tabs';

/**
 * Category-scoped leaderboards landing. Same UI as `/leaderboards`,
 * but the active tab is driven by the URL path — `/leaderboards/traders`,
 * `/leaderboards/creators`, `/leaderboards/stocks`, `/leaderboards/clans`.
 *
 * Why a subroute and not a query string: the colocated
 * `opengraph-image.tsx` only receives path segment params, not
 * `searchParams`, so a query-string approach can't drive a
 * category-scoped OG. A path segment per category gives each
 * board its own canonical URL + its own filtered share card.
 */
const VALID_CATEGORIES: ReadonlySet<LeaderboardTab> = new Set([
  'traders',
  'creators',
  'stocks',
  'clans',
]);

const CATEGORY_TITLES: Record<LeaderboardTab, string> = {
  traders: 'Top Traders',
  creators: 'Top Creators',
  stocks: 'Top Stocks',
  clans: 'Top Clans',
};

export function generateStaticParams() {
  return [
    { category: 'traders' },
    { category: 'creators' },
    { category: 'stocks' },
    { category: 'clans' },
  ];
}

function parseCategory(raw: string): LeaderboardTab | null {
  return VALID_CATEGORIES.has(raw as LeaderboardTab) ? (raw as LeaderboardTab) : null;
}

export async function generateMetadata({
  params,
}: {
  params: { category: string };
}): Promise<Metadata> {
  const category = parseCategory(params.category);
  if (!category) return { title: 'Leaderboards — Stock Wars' };
  const title = `${CATEGORY_TITLES[category]} — Stock Wars`;
  const canonical = `${siteOriginServer()}/leaderboards/${category}`;
  return {
    title,
    description: `${CATEGORY_TITLES[category]} on Stock Wars. Updated weekly.`,
    alternates: { canonical },
    openGraph: {
      title: `${CATEGORY_TITLES[category]} on Stock Wars`,
      description: `${CATEGORY_TITLES[category]} on Stock Wars. Updated weekly.`,
      url: canonical,
      siteName: 'Stock Wars',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${CATEGORY_TITLES[category]} on Stock Wars`,
      description: `${CATEGORY_TITLES[category]} on Stock Wars. Updated weekly.`,
    },
  };
}

export default function LeaderboardsCategoryPage({
  params,
}: {
  params: { category: string };
}) {
  const category = parseCategory(params.category);
  if (!category) notFound();
  return <LeaderboardTabs initialTab={category} />;
}
