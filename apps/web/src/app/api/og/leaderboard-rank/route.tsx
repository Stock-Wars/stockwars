import {
  OG_CACHE_PARAMETRIC,
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  formatCents,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import type { PublicLeaderboardRank } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';

// Per-user leaderboard rank card. Reads as an achievement moment —
// medal-colored badge for top 3, lime for ranks 4+, with the
// username + metric in a balanced two-column layout.
//
// `dynamic = 'force-dynamic'` keeps Next from memoizing — ranks
// move on every weekly reset, sometimes within a session, and a
// stale rank in the share preview reads as either a flex on the
// wrong number or (worse) a humblebrag we accidentally framed.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TITLE_BY_CATEGORY: Record<PublicLeaderboardRank['category'], string> = {
  TOP_TRADERS_WEEKLY: 'TOP TRADERS',
  TOP_CREATORS_WEEKLY: 'TOP CREATORS',
  TOP_STOCKS_WEEKLY: 'TOP STOCKS',
};

const SUBTITLE_BY_CATEGORY: Record<PublicLeaderboardRank['category'], string> = {
  TOP_TRADERS_WEEKLY: 'TRADERS LEADERBOARD',
  TOP_CREATORS_WEEKLY: 'CREATORS LEADERBOARD',
  TOP_STOCKS_WEEKLY: 'STOCKS LEADERBOARD',
};

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get('userId') ?? '';
  const category = (req.nextUrl.searchParams.get('category') ?? 'top_traders_weekly').toLowerCase();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) {
    return new Response('invalid userId', { status: 400 });
  }

  const base = apiBaseUrl();
  let rank: PublicLeaderboardRank;
  try {
    const res = await fetch(
      `${base}/api/public/users/by-id/${encodeURIComponent(userId)}/leaderboard-rank?category=${encodeURIComponent(category)}`,
      { cache: 'no-store' },
    );
    if (!res.ok) return new Response('not found', { status: 404 });
    rank = (await res.json()) as PublicLeaderboardRank;
  } catch (err) {
    return new Response(
      `og fetch failed for user ${userId}: ${err instanceof Error ? err.message : 'unknown'}`,
      { status: 502 },
    );
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
  // Gold / silver / bronze for podium ranks; lime for everyone else.
  // Same constants as the in-app `<TopThreePodium />` component so the
  // badge tints match what users already associate with each slot.
  const medalColor =
    rank.rank === 1 ? og.gold : rank.rank === 2 ? '#C8CCD8' : rank.rank === 3 ? '#CD7F32' : og.lime;
  const isPodium = rank.rank <= 3;
  const initial = rank.username.charAt(0).toUpperCase();
  const title = TITLE_BY_CATEGORY[rank.category];
  const subtitle = SUBTITLE_BY_CATEGORY[rank.category];

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: 56,
        fontFamily: 'body',
        // Subtle radial-style gradient via a tinted overlay rect
        // (satori doesn't render CSS radial-gradient backgrounds
        // reliably, so we layer a solid color instead). The medal
        // glow does the heavy lifting visually.
        position: 'relative',
      }}
    >
      {/* row 1: wordmark + category pill */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {/* Brand wordmark in the corner — social-tuned PNG. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={147} height={44} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            paddingLeft: 18,
            paddingRight: 18,
            paddingTop: 8,
            paddingBottom: 8,
            borderRadius: 9999,
            backgroundColor: og.surface,
            border: `1px solid ${og.border}`,
            fontFamily: 'mono',
            fontSize: 18,
            letterSpacing: 1.5,
            color: og.textSecondary,
          }}
        >
          {title} · THIS WEEK
        </div>
      </div>

      {/* center: medal + username + rank statement */}
      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 56,
          marginTop: 16,
        }}
      >
        {/* Medal badge — rounded square containing #N. Top 3 get a
            stronger inset border + outer glow; ranks 4+ get a
            subtler lime-on-surface treatment. */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 280,
            height: 280,
            borderRadius: 36,
            backgroundColor: isPodium ? `${medalColor}1A` : og.surface,
            border: `4px solid ${medalColor}`,
            // 0xCC = 80% alpha for the outer glow on podium ranks
            // — visible but not flash-bang. 0x33 = 20% for ranks 4+.
            boxShadow: isPodium
              ? `0 0 60px ${medalColor}80, inset 0 0 40px ${medalColor}33`
              : `0 0 30px ${medalColor}33`,
            flexShrink: 0,
          }}
        >
          <span
            style={{
              fontFamily: 'display',
              fontSize: 160,
              fontWeight: 700,
              color: medalColor,
              lineHeight: 1,
              letterSpacing: -4,
            }}
          >
            #{rank.rank}
          </span>
        </div>

        {/* Right column: avatar + username + rank statement + metric */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              style={{
                width: 72,
                height: 72,
                borderRadius: 9999,
                backgroundColor: og.lime,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: og.midnight,
                fontFamily: 'display',
                fontSize: 36,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {initial}
            </div>
            <span
              style={{
                fontFamily: 'display',
                fontSize: 56,
                color: og.textPrimary,
                lineHeight: 1.05,
                display: '-webkit-box',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                WebkitLineClamp: 1,
                WebkitBoxOrient: 'vertical' as const,
              }}
            >
              @{rank.username}
            </span>
          </div>
          <div
            style={{
              fontFamily: 'body',
              fontSize: 28,
              color: og.textSecondary,
              lineHeight: 1.2,
            }}
          >
            Ranked{' '}
            <span style={{ color: medalColor, fontFamily: 'display', fontWeight: 700 }}>
              {ordinal(rank.rank)}
            </span>{' '}
            on the {subtitle.replace(' LEADERBOARD', '').toLowerCase()} board
          </div>
          {/* Metric block — the actual number that earned the rank.
              Visually heavier than the in-app row so it dominates
              the secondary half of the card. */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              marginTop: 8,
              paddingTop: 16,
              borderTop: `1px solid ${og.border}`,
            }}
          >
            <span
              style={{
                fontFamily: 'mono',
                fontSize: 14,
                color: og.textSecondary,
                textTransform: 'uppercase',
                letterSpacing: 1.5,
              }}
            >
              {rank.metricLabel}
            </span>
            <span
              style={{
                fontFamily: 'mono',
                fontSize: 48,
                color: og.lime,
                lineHeight: 1,
              }}
            >
              {formatCents(rank.metricCents, { compact: true })}
            </span>
          </div>
        </div>
      </div>

      {/* row 4: URL hint */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontFamily: 'mono',
          fontSize: 18,
          color: og.lime,
          marginTop: 24,
        }}
      >
        <span>stockwars.app/leaderboards</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts,
      headers: { 'Cache-Control': OG_CACHE_PARAMETRIC },
    },
  );
}

/**
 * Ordinal suffix for ranks ("1st", "2nd", "3rd", "4th", ...). Naive
 * but correct for the 1-100 range we ever surface here — the
 * `_, 11, 12, 13` tier-three exceptions ride along automatically
 * because we check the last two digits before the last one.
 */
function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}
