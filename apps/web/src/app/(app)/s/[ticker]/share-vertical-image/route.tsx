import {
  OG_CACHE_CONTROL,
  OG_VERTICAL_HEIGHT,
  OG_VERTICAL_WIDTH,
  apiBaseUrl,
  formatPriceCenti,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import type { PublicCandles, PublicStock } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';

/**
 * Per-stock 9:16 (1080×1920) share asset for TikTok, Instagram
 * Stories, Snap Stories, and IG Reels. Mirrors the layout of the
 * horizontal OG image but rearranged for portrait — wordmark + ticker
 * stack vertically, candle chart fills the middle band, price + 24h
 * change sit below the chart, and the bottom band carries the URL +
 * legal-adjacent "13+ only · play money only" copy.
 *
 * Why a separate route instead of overloading `opengraph-image.tsx`:
 *   - Next.js' metadata convention assumes a single OG image per
 *     route (the one iMessage / X / Discord auto-embed). That image
 *     is locked at 1200×630.
 *   - The social-share flow wants 1080×1920 — different aspect, same
 *     data. Splitting them keeps the iMessage preview crisp while
 *     giving TikTok / IG Story a properly-formatted portrait file.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Chart fills the middle portion of the canvas. Header + footer are
// fixed-height stacks; the chart adapts to whatever space remains.
const CHART_W = 1000;
const CHART_H = 720;
const CHART_X_PAD = 40;
const CHART_Y_TOP = 16;
const CHART_Y_BOTTOM = CHART_H - 16;
const PRICE_TOP = CHART_Y_TOP;
const PRICE_BOTTOM = CHART_Y_TOP + (CHART_Y_BOTTOM - CHART_Y_TOP) * 0.78;
const VOLUME_TOP = PRICE_BOTTOM + 12;
const VOLUME_BOTTOM = CHART_Y_BOTTOM;
const SPARSE_THRESHOLD = 40;
const MAX_VISIBLE = 80;
const RIGHT_OFFSET = 8;
const WICK_STROKE_W = 2;
const BODY_HALF_W_RATIO = 0.35;
const MIN_BODY_HALF_W = 2;
const MAX_BODY_HALF_W = 10;

export async function GET(_request: Request, { params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase();
  if (!/^[A-Z0-9]{1,32}$/.test(ticker)) {
    return new Response('invalid ticker', { status: 400 });
  }

  const base = apiBaseUrl();
  let stock: PublicStock | null = null;
  let candles: PublicCandles['candles'] = [];
  try {
    const [stockRes, candleRes] = await Promise.all([
      fetch(`${base}/api/public/stocks/${encodeURIComponent(ticker)}`, {
        cache: 'no-store',
      }).catch(() => null),
      fetch(`${base}/api/public/stocks/${encodeURIComponent(ticker)}/candles?range=15m&limit=80`, {
        cache: 'no-store',
      }).catch(() => null),
    ]);
    if (stockRes?.ok) {
      stock = (await stockRes.json()) as PublicStock;
    }
    if (candleRes?.ok) {
      const body = (await candleRes.json()) as PublicCandles;
      candles = body.candles;
    }
    if (stock && candles.length < 20) {
      for (const range of ['1h', '4h', '5m', '1m'] as const) {
        const res = await fetch(
          `${base}/api/public/stocks/${encodeURIComponent(ticker)}/candles?range=${range}&limit=80`,
          { cache: 'no-store' },
        ).catch(() => null);
        if (!res?.ok) continue;
        const body = (await res.json()) as PublicCandles;
        if (body.candles.length > candles.length) candles = body.candles;
        if (candles.length >= 20) break;
      }
    }
  } catch {
    // Swallow — fall through to the no-stock branded card.
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);

  if (!stock) {
    return new ImageResponse(<FallbackCard ticker={ticker} logoSrc={logoSrc} />, {
      width: OG_VERTICAL_WIDTH,
      height: OG_VERTICAL_HEIGHT,
      fonts,
      headers: { 'Cache-Control': OG_CACHE_CONTROL },
    });
  }

  const layout = candles.length >= 2 ? layoutChart(candles) : null;
  const displayName =
    stock.displayName.length > 22 ? `${stock.displayName.slice(0, 21)}…` : stock.displayName;
  const change = stock.change24hBps ?? 0;
  const changePct = change / 100;
  const changeColor = change > 0 ? og.up : change < 0 ? og.down : og.textSecondary;

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: '80px 60px',
        fontFamily: 'body',
      }}
    >
      {/* Header — wordmark + branded chip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={260} height={78} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            padding: '10px 22px',
            borderRadius: 9999,
            backgroundColor: `${og.lime}22`,
            color: og.lime,
            fontFamily: 'mono',
            fontSize: 22,
            letterSpacing: 1,
          }}
        >
          stockwars.app
        </div>
      </div>

      {/* Ticker hero block — stacks the ticker on top of the display
          name so the post reads as a stock spotlight at a glance. */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          marginTop: 80,
        }}
      >
        <div
          style={{
            fontFamily: 'display',
            fontSize: 160,
            fontWeight: 800,
            color: og.lime,
            lineHeight: 0.95,
            letterSpacing: -3,
            display: 'flex',
          }}
        >
          ${ticker}
        </div>
        <div
          style={{
            fontFamily: 'display',
            fontSize: 48,
            color: og.textPrimary,
            lineHeight: 1.1,
            display: 'flex',
          }}
        >
          {displayName}
        </div>
      </div>

      {/* Chart panel */}
      <div
        style={{
          display: 'flex',
          marginTop: 56,
          width: CHART_W,
          height: CHART_H,
          borderRadius: 24,
          backgroundColor: og.surface,
          border: `1px solid ${og.border}`,
          padding: CHART_X_PAD,
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {layout ? (
          <>
            <svg
              width={CHART_W - CHART_X_PAD * 2}
              height={CHART_H - CHART_X_PAD * 2}
              viewBox={`0 0 ${CHART_W - CHART_X_PAD * 2} ${CHART_H - CHART_X_PAD * 2}`}
              style={{ display: 'flex' }}
            >
              <title>{`${ticker} candles`}</title>
              {layout.priceTicks.map((t) => (
                <line
                  key={`g-${t.y}`}
                  x1={0}
                  x2={CHART_W - CHART_X_PAD * 2}
                  y1={t.y}
                  y2={t.y}
                  stroke={og.gridLine}
                  strokeWidth={1}
                />
              ))}
              {layout.candles.map((c) => (
                <rect
                  key={`vol-${c.x}`}
                  x={c.x - c.bodyHalfW}
                  y={c.volumeY}
                  width={c.bodyHalfW * 2}
                  height={Math.max(0.5, c.volumeH)}
                  fill={c.up ? og.volumeUp : og.volumeDown}
                />
              ))}
              {layout.candles.map((c) => (
                <g key={`c-${c.x}`}>
                  <line
                    x1={c.x}
                    x2={c.x}
                    y1={c.wickY1}
                    y2={c.wickY2}
                    stroke={c.up ? og.wickUp : og.wickDown}
                    strokeWidth={WICK_STROKE_W}
                  />
                  <rect
                    x={c.x - c.bodyHalfW}
                    y={c.bodyY}
                    width={c.bodyHalfW * 2}
                    height={c.bodyH}
                    fill={c.up ? og.up : og.down}
                  />
                </g>
              ))}
            </svg>
          </>
        ) : (
          <div
            style={{
              display: 'flex',
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              color: og.textSecondary,
              fontFamily: 'mono',
              fontSize: 28,
            }}
          >
            No trades yet — be the first
          </div>
        )}
      </div>

      {/* Price + change block */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          marginTop: 56,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span
            style={{
              fontFamily: 'mono',
              fontSize: 22,
              color: og.textSecondary,
              letterSpacing: 3,
              textTransform: 'uppercase',
              display: 'flex',
            }}
          >
            Price
          </span>
          <span
            style={{
              fontFamily: 'mono',
              fontSize: 110,
              color: og.lime,
              fontWeight: 700,
              lineHeight: 1,
              letterSpacing: -2,
              display: 'flex',
            }}
          >
            {formatPriceCenti(stock.priceCentiCents)}
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            padding: '12px 24px',
            borderRadius: 9999,
            backgroundColor: `${changeColor}22`,
            border: `2px solid ${changeColor}`,
            color: changeColor,
            fontFamily: 'mono',
            fontSize: 44,
            fontWeight: 800,
            letterSpacing: -0.5,
          }}
        >
          {change > 0 ? '+' : change < 0 ? '−' : ''}
          {Math.abs(changePct).toFixed(2)}%
        </div>
      </div>

      {/* Footer — pinned to the bottom of the canvas */}
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'mono',
          fontSize: 22,
          color: og.textSecondary,
        }}
      >
        <span style={{ color: og.lime }}>Trade $ {ticker} on stockwars.app</span>
        <span>13+ only · play money</span>
      </div>
    </div>,
    {
      width: OG_VERTICAL_WIDTH,
      height: OG_VERTICAL_HEIGHT,
      fonts,
      headers: { 'Cache-Control': OG_CACHE_CONTROL },
    },
  );
}

function FallbackCard({ ticker, logoSrc }: { ticker: string; logoSrc: string }): JSX.Element {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: og.midnight,
        color: og.textPrimary,
        padding: '80px 60px',
        fontFamily: 'body',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={260} height={78} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            padding: '10px 22px',
            borderRadius: 9999,
            backgroundColor: `${og.lime}22`,
            color: og.lime,
            fontFamily: 'mono',
            fontSize: 22,
          }}
        >
          stockwars.app
        </div>
      </div>
      <div
        style={{
          marginTop: 200,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 20,
        }}
      >
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 28,
            color: og.textSecondary,
            letterSpacing: 6,
            textTransform: 'uppercase',
            display: 'flex',
          }}
        >
          Stock
        </span>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 220,
            fontWeight: 800,
            color: og.lime,
            lineHeight: 0.95,
            letterSpacing: -4,
            display: 'flex',
          }}
        >
          ${ticker}
        </span>
        <span
          style={{
            fontFamily: 'body',
            fontSize: 30,
            color: og.textPrimary,
            display: 'flex',
            marginTop: 40,
          }}
        >
          Trade it on Stock Wars
        </span>
      </div>
      <div
        style={{
          marginTop: 'auto',
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'mono',
          fontSize: 22,
          color: og.textSecondary,
        }}
      >
        <span style={{ color: og.lime }}>stockwars.app</span>
        <span>13+ only · play money</span>
      </div>
    </div>
  );
}

function layoutChart(candles: PublicCandles['candles']) {
  const innerW = CHART_W - CHART_X_PAD * 2;
  const innerH = CHART_H - CHART_X_PAD * 2;
  // Scale the vertical chart constants into the inner-viewbox space.
  const yScale = innerH / CHART_H;
  const priceTop = PRICE_TOP * yScale;
  const priceBottom = PRICE_BOTTOM * yScale;
  const volTop = VOLUME_TOP * yScale;
  const volBottom = VOLUME_BOTTOM * yScale;

  const N = candles.length;
  let visible: PublicCandles['candles'];
  let totalSlots: number;
  let leftSlotIndex: number;
  if (N >= MAX_VISIBLE) {
    visible = candles.slice(N - MAX_VISIBLE);
    totalSlots = MAX_VISIBLE + RIGHT_OFFSET;
    leftSlotIndex = 0;
  } else if (N >= SPARSE_THRESHOLD) {
    visible = candles;
    totalSlots = N + RIGHT_OFFSET;
    leftSlotIndex = 0;
  } else {
    visible = candles;
    totalSlots = SPARSE_THRESHOLD + RIGHT_OFFSET;
    const emptySlots = SPARSE_THRESHOLD - N;
    leftSlotIndex = Math.floor(emptySlots / 2);
  }

  const slotW = innerW / totalSlots;
  const bodyHalfW = Math.max(MIN_BODY_HALF_W, Math.min(slotW * BODY_HALF_W_RATIO, MAX_BODY_HALF_W));

  const highs = visible.map((c) => c.high);
  const lows = visible.map((c) => c.low);
  const priceMaxRaw = Math.max(...highs);
  const priceMinRaw = Math.min(...lows);
  const priceRange = Math.max(1e-9, priceMaxRaw - priceMinRaw);
  const pricePad = priceRange * 0.04;
  const priceMax = priceMaxRaw + pricePad;
  const priceMin = priceMinRaw - pricePad;
  const volMax = Math.max(1e-9, ...visible.map((c) => c.volume));

  const py = (price: number) =>
    priceTop +
    (priceBottom - priceTop) -
    ((price - priceMin) / (priceMax - priceMin)) * (priceBottom - priceTop);
  const vy = (volume: number) => {
    const h = (volume / volMax) * (volBottom - volTop);
    return { y: volBottom - h, h };
  };

  const laidOut = visible.map((c, i) => {
    const x = slotW * (leftSlotIndex + i + 0.5);
    const up = c.close >= c.open;
    const yOpen = py(c.open);
    const yClose = py(c.close);
    const bodyY = Math.min(yOpen, yClose);
    const bodyH = Math.max(1, Math.abs(yClose - yOpen));
    const v = vy(c.volume);
    return {
      x,
      up,
      bodyHalfW,
      bodyY,
      bodyH,
      wickY1: py(c.high),
      wickY2: py(c.low),
      volumeY: v.y,
      volumeH: v.h,
    };
  });

  const tickCount = 5;
  const priceTicks = Array.from({ length: tickCount }, (_, i) => {
    const t = i / (tickCount - 1);
    const value = priceMin + t * (priceMax - priceMin);
    return { value, y: py(value) };
  });

  return { candles: laidOut, priceTicks };
}
