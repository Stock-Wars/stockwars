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

// Leaderboards share card. Fetches the public top-3 summary endpoint
// (`/api/public/leaderboards/summary`) and renders the actual weekly
// standings — earlier this was a static "podium" placeholder, which
// failed the "make the share read as a real leaderboard, not a
// brochure" bar. The endpoint returns rank + handle + headline
// metric per category, which is exactly what the three podium
// columns surface here.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Stock Wars Weekly Leaderboards';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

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

const MEDAL: Record<number, string> = {
  1: og.gold,
  2: '#C8CCD8',
  3: '#CD7F32',
};

export default async function Image() {
  // Fetch + degrade gracefully. If the API is unreachable we still
  // render a branded card with empty rank slots — better than 502'ing
  // and dropping iMessage to the favicon fallback.
  let summary: SummaryResponse | null = null;
  try {
    const res = await fetch(`${apiBaseUrl()}/api/public/leaderboards/summary?period=weekly`, {
      cache: 'no-store',
    }).catch(() => null);
    if (res?.ok) summary = (await res.json()) as SummaryResponse;
  } catch {
    // Fall through to placeholder rows.
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);

  const traderRows = padRows(
    (summary?.traders ?? []).map((r) => ({
      rank: r.rank,
      primary: `@${r.username}`,
      secondary: formatCents(BigInt(r.netWorthCents), { compact: true }),
    })),
  );
  const creatorRows = padRows(
    (summary?.creators ?? []).map((r) => ({
      rank: r.rank,
      primary: `@${r.username}`,
      secondary: r.topTicker ? `$${r.topTicker}` : `${r.stocksCount} stocks`,
    })),
  );
  const stockRows = padRows(
    (summary?.stocks ?? []).map((r) => ({
      rank: r.rank,
      primary: `$${r.ticker}`,
      secondary: r.gainBps !== null ? formatBps(r.gainBps) : r.displayName,
    })),
  );

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: 48,
        fontFamily: 'body',
        backgroundImage: `linear-gradient(135deg, ${og.lime}10 0%, transparent 45%, transparent 100%)`,
      }}
    >
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={210} height={63} style={{ display: 'flex' }} />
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

      {/* Title */}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 18, gap: 4 }}>
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 14,
            color: og.gold,
            letterSpacing: 6,
            textTransform: 'uppercase',
          }}
        >
          Leaderboards · This Week
        </span>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 48,
            fontWeight: 700,
            color: og.textPrimary,
            lineHeight: 1,
            display: 'flex',
          }}
        >
          Top of the week.
        </span>
      </div>

      {/* Three category columns with real top-3 rows */}
      <div
        style={{
          display: 'flex',
          flex: 1,
          marginTop: 28,
          gap: 18,
        }}
      >
        <CategoryCard title="Traders" subtitle="By net worth" rows={traderRows} accent={og.up} />
        <CategoryCard
          title="Creators"
          subtitle="By creator volume"
          rows={creatorRows}
          accent={og.lime}
          highlight
        />
        <CategoryCard title="Stocks" subtitle="By weekly gain" rows={stockRows} accent={og.down} />
      </div>

      {/* Footer */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 20,
          fontFamily: 'mono',
          fontSize: 18,
          color: og.lime,
        }}
      >
        <span>stockwars.app/leaderboards</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>,
    {
      ...size,
      fonts,
    },
  );
}

type Row = { rank: number; primary: string; secondary: string };

// Pad up to 3 rows so a category with fewer than 3 entries still
// renders a balanced column instead of collapsing.
function padRows(rows: Row[]): Row[] {
  const padded = [...rows];
  while (padded.length < 3) {
    padded.push({ rank: padded.length + 1, primary: '—', secondary: '' });
  }
  return padded.slice(0, 3);
}

function CategoryCard({
  title,
  subtitle,
  rows,
  accent,
  highlight,
}: {
  title: string;
  subtitle: string;
  rows: Row[];
  accent: string;
  highlight?: boolean;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        padding: '20px 18px',
        gap: 14,
        borderRadius: 18,
        border: `1px solid ${highlight ? `${og.lime}55` : og.border}`,
        backgroundColor: og.surface,
        boxShadow: highlight
          ? `0 0 0 2px ${og.lime}22, 0 16px 40px ${og.midnight}aa`
          : `0 8px 24px ${og.midnight}88`,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 28,
            fontWeight: 700,
            color: og.textPrimary,
            display: 'flex',
          }}
        >
          {title}
        </span>
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 12,
            color: og.textSecondary,
            letterSpacing: 2,
            textTransform: 'uppercase',
            display: 'flex',
          }}
        >
          {subtitle}
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          marginTop: 'auto',
        }}
      >
        {rows.map((r) => (
          <div
            key={`${title}-${r.rank}`}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '10px 12px',
              borderRadius: 12,
              backgroundColor: og.midnight,
              border: `1px solid ${og.border}`,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 30,
                height: 30,
                borderRadius: 999,
                backgroundColor: `${MEDAL[r.rank] ?? accent}22`,
                color: MEDAL[r.rank] ?? accent,
                fontFamily: 'mono',
                fontWeight: 700,
                fontSize: 13,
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
                gap: 1,
              }}
            >
              <span
                style={{
                  fontFamily: 'display',
                  fontSize: 18,
                  fontWeight: 700,
                  color: og.textPrimary,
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
                    fontSize: 13,
                    color: accent,
                    display: 'flex',
                  }}
                >
                  {r.secondary}
                </span>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
