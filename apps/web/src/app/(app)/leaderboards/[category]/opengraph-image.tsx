import {
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  formatBps,
  formatCents,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import { ImageResponse } from 'next/og';

// Category-scoped leaderboards OG card. One board per share so the
// preview reads at a glance instead of cramming all three categories
// into a 1200×630 tile — that earlier "all-in-one" card was the
// "too packed" complaint that drove this restructure.
//
// Fetches the same public summary endpoint as the index OG but
// keeps only the rows for the active `category` segment. Top-3 per
// category, large rows that fill the canvas vertically.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Stock Wars Leaderboard';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

type Category = 'traders' | 'creators' | 'stocks' | 'clans';

const CATEGORY_TITLES: Record<Category, string> = {
  traders: 'Top Traders',
  creators: 'Top Creators',
  stocks: 'Top Stocks',
  clans: 'Top Clans',
};

const CATEGORY_SUBTITLES: Record<Category, string> = {
  traders: 'Highest net worth on the board',
  creators: 'Most volume on stocks they made',
  stocks: 'Biggest weekly movers',
  clans: 'Member counts updated live',
};

const MEDAL: Record<number, string> = {
  1: og.gold,
  2: '#C8CCD8',
  3: '#CD7F32',
};

type SummaryResponse = {
  period: 'weekly' | 'all_time';
  traders: Array<{
    rank: number;
    username: string;
    netWorthCents: string;
    weekGainCents: string | null;
  }>;
  creators: Array<{
    rank: number;
    username: string;
    cashInCents: string;
    stocksCount: number;
    topTicker: string | null;
  }>;
  stocks: Array<{
    rank: number;
    ticker: string;
    displayName: string;
    gainBps: number | null;
  }>;
};

function isCategory(s: string): s is Category {
  return s === 'traders' || s === 'creators' || s === 'stocks' || s === 'clans';
}

type Row = { rank: number; primary: string; secondary: string };

function padRows(rows: Row[]): Row[] {
  const padded = [...rows];
  while (padded.length < 3) {
    padded.push({ rank: padded.length + 1, primary: '—', secondary: '' });
  }
  return padded.slice(0, 3);
}

export default async function Image({
  params,
}: {
  params: { category: string };
}) {
  if (!isCategory(params.category)) {
    return new Response('invalid category', { status: 400 });
  }
  const category: Category = params.category;
  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);

  // Clans aren't part of the summary endpoint yet — render an empty
  // 3-row column. If it becomes important, the public endpoint can
  // grow a `clans` field alongside the existing three.
  let rows: Row[] = [];
  if (category !== 'clans') {
    let summary: SummaryResponse | null = null;
    try {
      const res = await fetch(`${apiBaseUrl()}/api/public/leaderboards/summary?period=weekly`, {
        cache: 'no-store',
      }).catch(() => null);
      if (res?.ok) summary = (await res.json()) as SummaryResponse;
    } catch {
      // Fall through to placeholder rows.
    }
    if (summary) {
      if (category === 'traders') {
        rows = summary.traders.map((r) => ({
          rank: r.rank,
          primary: `@${r.username}`,
          secondary: formatCents(BigInt(r.netWorthCents), { compact: true }),
        }));
      } else if (category === 'creators') {
        rows = summary.creators.map((r) => ({
          rank: r.rank,
          primary: `@${r.username}`,
          secondary: r.topTicker ? `$${r.topTicker}` : `${r.stocksCount} stocks`,
        }));
      } else if (category === 'stocks') {
        rows = summary.stocks.map((r) => ({
          rank: r.rank,
          primary: `$${r.ticker}`,
          secondary: r.gainBps !== null ? formatBps(r.gainBps) : r.displayName,
        }));
      }
    }
  }
  const paddedRows = padRows(rows);
  const accent =
    category === 'traders'
      ? og.up
      : category === 'creators'
        ? og.lime
        : category === 'stocks'
          ? og.down
          : og.gold;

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
        backgroundImage: `linear-gradient(135deg, ${accent}10 0%, transparent 50%, transparent 100%)`,
      }}
    >
      {/* Header — wordmark + Live pill */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={240} height={72} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 16px',
            borderRadius: 999,
            border: `1px solid ${og.lime}55`,
            backgroundColor: og.surface,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              borderRadius: 999,
              backgroundColor: og.lime,
              display: 'flex',
            }}
          />
          <span
            style={{
              fontFamily: 'mono',
              fontSize: 16,
              color: og.lime,
              letterSpacing: 2,
              textTransform: 'uppercase',
            }}
          >
            Live · Weekly
          </span>
        </div>
      </div>

      {/* Title block — kept compact so three big leaderboard rows
          have room to breathe. The earlier 84 px display run got
          clipped by the row stack at 630 px tall. */}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 18, gap: 4 }}>
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 14,
            color: og.gold,
            letterSpacing: 6,
            textTransform: 'uppercase',
            display: 'flex',
          }}
        >
          Leaderboards · This Week
        </span>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 54,
            fontWeight: 700,
            color: og.textPrimary,
            lineHeight: 1,
            display: 'flex',
          }}
        >
          {CATEGORY_TITLES[category]}
        </span>
        <span
          style={{
            fontFamily: 'body',
            fontSize: 17,
            color: og.textSecondary,
            marginTop: 2,
            display: 'flex',
          }}
        >
          {CATEGORY_SUBTITLES[category]}
        </span>
      </div>

      {/* Three big leaderboard rows — fill the rest of the canvas */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          marginTop: 18,
          gap: 10,
          justifyContent: 'center',
        }}
      >
        {paddedRows.map((r) => {
          const medalColor = MEDAL[r.rank] ?? accent;
          return (
            <div
              key={`${category}-${r.rank}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 20,
                padding: '14px 22px',
                borderRadius: 16,
                backgroundColor: og.surface,
                border: `1px solid ${r.rank === 1 ? `${medalColor}44` : og.border}`,
                boxShadow:
                  r.rank === 1
                    ? `0 0 0 2px ${medalColor}33, 0 12px 32px ${og.midnight}88`
                    : `0 6px 16px ${og.midnight}66`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 54,
                  height: 54,
                  borderRadius: 999,
                  backgroundColor: `${medalColor}22`,
                  color: medalColor,
                  fontFamily: 'mono',
                  fontWeight: 700,
                  fontSize: 22,
                  flexShrink: 0,
                }}
              >
                #{r.rank}
              </div>
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  flex: 1,
                  minWidth: 0,
                  gap: 4,
                }}
              >
                <span
                  style={{
                    fontFamily: 'display',
                    fontSize: 32,
                    fontWeight: 700,
                    color: og.textPrimary,
                    lineHeight: 1,
                    display: '-webkit-box',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    WebkitLineClamp: 1,
                    WebkitBoxOrient: 'vertical' as const,
                  }}
                >
                  {r.primary}
                </span>
                {r.secondary ? (
                  <span
                    style={{
                      fontFamily: 'mono',
                      fontSize: 17,
                      color: accent,
                      display: 'flex',
                    }}
                  >
                    {r.secondary}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 14,
          fontFamily: 'mono',
          fontSize: 18,
          color: og.lime,
        }}
      >
        <span>stockwars.app/leaderboards/{category}</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      ...size,
      fonts,
    },
  );
}
