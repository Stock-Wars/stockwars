import { siteOriginServer } from '@/lib/site-origin';
import type { Metadata } from 'next';
import { LeaderboardTabs } from './leaderboard-tabs';

// Phase 5: static OG metadata for the leaderboards index. The
// per-user "I ranked #N" share uses the parametric
// /api/og/leaderboard-rank endpoint instead — this metadata block
// is for the "share the leaderboard page itself" surface.
//
// No openGraph.images here — we fall back to the root layout's
// global default (Stock Wars wordmark card), which is the right
// preview for "share the leaderboards page" without forcing a
// per-board dynamic render.
export const metadata: Metadata = {
  title: 'Leaderboards — Stock Wars',
  description: 'Top traders, top creators, top stocks. Updated weekly.',
  openGraph: {
    title: 'Stock Wars Leaderboards',
    description: 'Top traders, top creators, top stocks. Updated weekly.',
    url: `${siteOriginServer()}/leaderboards`,
    siteName: 'Stock Wars',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Stock Wars Leaderboards',
    description: 'Top traders, top creators, top stocks. Updated weekly.',
  },
};

export default function LeaderboardsPage() {
  return <LeaderboardTabs />;
}
