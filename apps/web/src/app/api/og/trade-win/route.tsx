import {
  OG_CACHE_PARAMETRIC,
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  formatCents,
  og,
  ogFonts,
  ogLogoHorizontal,
  sparklinePath,
} from '@/lib/og-utils';
import type { PublicSparkline, PublicTrade } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const SPARK_W = 480;
const SPARK_H = 200;

export async function GET(req: NextRequest) {
  const tradeId = req.nextUrl.searchParams.get('tradeId') ?? '';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(tradeId)) {
    return new Response('invalid tradeId', { status: 400 });
  }

  const base = apiBaseUrl();
  let trade: PublicTrade;
  let spark: PublicSparkline | null = null;
  try {
    const tradeRes = await fetch(`${base}/api/public/trades/${encodeURIComponent(tradeId)}`, {
      cache: 'no-store',
    });
    if (!tradeRes.ok) return new Response('not found', { status: 404 });
    trade = (await tradeRes.json()) as PublicTrade;
    // Sparkline gives visual context. Optional — its absence
    // shouldn't crash the celebration card.
    const sparkRes = await fetch(
      `${base}/api/public/stocks/${encodeURIComponent(trade.ticker)}/sparkline`,
      { cache: 'no-store' },
    ).catch(() => null);
    if (sparkRes?.ok) {
      spark = (await sparkRes.json()) as PublicSparkline;
    }
  } catch (err) {
    return new Response(
      `og fetch failed for trade ${tradeId}: ${err instanceof Error ? err.message : 'unknown'}`,
      { status: 502 },
    );
  }

  const realized = trade.realizedPnlCents !== null ? BigInt(trade.realizedPnlCents) : null;
  // Headline shows the realized P&L when we have it; otherwise falls
  // back to the trade size. Both happen — a BUY trade can be shared
  // (no realized P&L) and the card still needs to render.
  const headlineCents = realized ?? BigInt(trade.totalCents);
  const positive = headlineCents >= 0n;
  const color = positive ? og.up : og.down;

  const path =
    spark && spark.points.length >= 2 ? sparklinePath(spark.points, SPARK_W, SPARK_H, 8) : null;

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);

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
      }}
    >
      {/* top: wordmark — social-tuned PNG */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc} alt="Stock Wars" width={147} height={44} style={{ display: 'flex' }} />

      {/* main content */}
      <div
        style={{
          display: 'flex',
          flex: 1,
          alignItems: 'center',
          gap: 32,
          marginTop: 24,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            flex: 1,
          }}
        >
          <span
            style={{
              fontFamily: 'body',
              fontSize: 28,
              color: og.textSecondary,
            }}
          >
            @{trade.username} just made
          </span>
          <span
            style={{
              fontFamily: 'display',
              fontSize: 96,
              color,
              lineHeight: 1,
            }}
          >
            {positive ? '+' : ''}
            {formatCents(headlineCents)}
          </span>
          <span
            style={{
              fontFamily: 'body',
              fontSize: 32,
              color: og.textPrimary,
              marginTop: 8,
            }}
          >
            trading <span style={{ fontFamily: 'mono', color: og.lime }}>${trade.ticker}</span>
          </span>
        </div>
        {path ? (
          <svg
            width={SPARK_W}
            height={SPARK_H}
            viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
            role="img"
            aria-label="Stock price sparkline"
            style={{
              borderRadius: 16,
              backgroundColor: og.surface,
              border: `1px solid ${og.border}`,
              flexShrink: 0,
            }}
          >
            <title>Stock price sparkline</title>
            <path d={path} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" />
          </svg>
        ) : null}
      </div>

      {/* bottom CTA */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontFamily: 'mono',
          fontSize: 22,
          color: og.lime,
          marginTop: 24,
        }}
      >
        <span>join the game at stockwars.app</span>
        <span style={{ color: og.textSecondary, fontSize: 16 }}>play money only</span>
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
