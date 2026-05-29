import {
  OG_CACHE_CONTROL,
  OG_HEIGHT,
  OG_WIDTH,
  apiBaseUrl,
  formatPriceCenti,
  og,
  ogFonts,
  ogLogoHorizontal,
} from '@/lib/og-utils';
import type { PublicCandles, PublicStock } from '@stockwars/api-client';
import { ImageResponse } from 'next/og';

// Per-stock OG image. Candles are rendered with the same colors,
// wick treatment, volume overlay, and watermark the in-app chart
// uses (lightweight-charts via chart-theme.ts) — the share preview
// reads as a screenshot of the actual app rather than a separate
// marketing artifact.
//
// `revalidate = 0` opts out of Next's per-route ISR cache. We do
// NOT export `dynamic` here — that flag belongs on page / route
// handlers; on metadata files (opengraph-image.tsx) it's
// undocumented and was silently breaking the build path
// (ERR_EMPTY_RESPONSE on direct visits). Freshness is achieved by
// `revalidate = 0` + `cache: 'no-store'` on the data fetches +
// the `?v=` cache-buster in generateMetadata.
export const runtime = 'nodejs';
export const revalidate = 0;
export const alt = 'Stock card on Stock Wars';
export const size = { width: OG_WIDTH, height: OG_HEIGHT };
export const contentType = 'image/png';

// Chart fills the rest of the canvas after the name/price header.
// Bumped up from 320 → 420 now that the OG is graph-dominant (no
// stat strip, no wordmark / pill rows eating vertical space).
const CHART_W = 1088;
const CHART_H = 420;
// Reserve space inside the chart panel: top padding for the
// watermark and price max label, bottom 22% for the volume overlay,
// right margin for the y-axis price ticks. Mirrors the in-app
// `scaleMargins` configuration (top: 0.02, bottom: 0.30) approximated
// for the fixed OG canvas.
const PRICE_TOP = 18;
const PRICE_BOTTOM = 336; // ~80% of 420
const VOLUME_TOP = 346; // ~82% of 420
const VOLUME_BOTTOM = 404;
const RIGHT_AXIS_W = 80;
// Mirror stock-chart.tsx's applyAutoZoom regimes (port from
// `apps/web/src/components/stock-chart.tsx`). Three buckets, same
// thresholds, so the OG renders the exact layout the user sees on
// the stock page:
//   - dense (>= MAX_VISIBLE): show last MAX_VISIBLE, right-anchored
//   - medium (>= SPARSE_THRESHOLD, < MAX_VISIBLE): all candles,
//     right-anchored, slot width derived from total slot count
//   - sparse (< SPARSE_THRESHOLD): centered cluster within
//     SPARSE_THRESHOLD slots so the candles read at a real chart's
//     proportions instead of stretching to fill empty width
const SPARSE_THRESHOLD = 40;
const MAX_VISIBLE = 120;
const RIGHT_OFFSET = 12;
// Wick width 1 px matches the in-app candlestick series stroke.
const WICK_STROKE_W = 1;
// Body half-width = 35% of slot is the lightweight-charts default.
// The min/max keep individual candles legible at extreme densities
// (1 px slot) and prevent oversized bodies if the formula ever
// produces a degenerate slot.
const BODY_HALF_W_RATIO = 0.35;
const MIN_BODY_HALF_W = 1;
const MAX_BODY_HALF_W = 6;

export default async function Image({ params }: { params: { ticker: string } }) {
  const ticker = params.ticker.toUpperCase();
  if (!/^[A-Z0-9]{1,32}$/.test(ticker)) {
    return new Response('invalid ticker', { status: 400 });
  }

  const base = apiBaseUrl();
  // Defensive fetch path. On any failure (API down, env misconfig,
  // network egress blocked from Vercel) we still render a branded
  // $TICKER card with a stylized candle silhouette instead of a 502
  // — a 502 means iMessage / Twitter / Discord fall back to the
  // favicon, which reads as a broken share. The branded fallback
  // keeps the post on-brand even when live data is unreachable.
  let stock: PublicStock | null = null;
  let candles: PublicCandles['candles'] = [];
  try {
    const [stockRes, candleRes] = await Promise.all([
      fetch(`${base}/api/public/stocks/${encodeURIComponent(ticker)}`, { cache: 'no-store' }).catch(
        () => null,
      ),
      // Pull the API max so the chart can pack 100+ candles tight
      // when the data exists — the in-app chart's locked-bar-spacing
      // look only kicks in at high candle counts, and a sparser
      // dataset is what produces the "fat fake-looking candle"
      // complaint. range=15m at 120 covers the last ~30h with
      // enough density that established stocks read as real charts.
      fetch(`${base}/api/public/stocks/${encodeURIComponent(ticker)}/candles?range=15m&limit=120`, {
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
    // Coarser fallback ladder for established stocks — if 15m had
    // nothing dense (off-hours, sparse trading), step up to 1h then
    // 4h. Younger stocks step DOWN to 5m / 1m to surface the few
    // trades they have at all.
    if (stock && candles.length < 20) {
      for (const range of ['1h', '4h', '5m', '1m'] as const) {
        const res = await fetch(
          `${base}/api/public/stocks/${encodeURIComponent(ticker)}/candles?range=${range}&limit=120`,
          { cache: 'no-store' },
        ).catch(() => null);
        if (!res?.ok) continue;
        const body = (await res.json()) as PublicCandles;
        if (body.candles.length > candles.length) candles = body.candles;
        if (candles.length >= 20) break;
      }
    }
  } catch {
    // Swallow — we'll fall through to the branded card below with
    // whatever data did come back (often nothing).
  }

  // No stock data → render the branded fallback card. Same chrome,
  // ticker as the focal element, faux candle silhouette so the share
  // still reads as a finance app preview instead of a blank
  // marketing tile.
  if (!stock) {
    const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
    return new ImageResponse(<FallbackCard ticker={ticker} logoSrc={logoSrc} />, {
      ...size,
      fonts,
    });
  }

  const [fonts, logoSrc] = await Promise.all([ogFonts(), ogLogoHorizontal()]);
  const layout = candles.length >= 2 ? layoutChart(candles) : null;
  // Truncate the display name aggressively so it never wraps onto a
  // second line and pushes the chart off-canvas. The font is 60 px
  // display weight — anything past ~22 chars eats the price slot.
  const displayName =
    stock.displayName.length > 28 ? `${stock.displayName.slice(0, 27)}…` : stock.displayName;
  // logoSrc reserved for the fallback path; not used in the live
  // card body (which is intentionally chart-dominant — just graph,
  // name, price, per spec).
  void logoSrc;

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
      {/* Header row — display name (left) + headline price (right).
          Wordmark, 24 h pill, creator handle, market cap / holders /
          24 h trades stat strip, and the trailing URL are all
          intentionally absent: the spec is "graph, name, price". */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          gap: 32,
        }}
      >
        <div
          style={{
            fontFamily: 'display',
            fontSize: 68,
            color: og.textPrimary,
            lineHeight: 1,
            flex: 1,
            minWidth: 0,
            display: 'flex',
          }}
        >
          {displayName}
        </div>
        <div
          style={{
            fontFamily: 'mono',
            fontSize: 96,
            color: og.lime,
            lineHeight: 1,
            flexShrink: 0,
            display: 'flex',
          }}
        >
          {formatPriceCenti(stock.priceCentiCents)}
        </div>
      </div>

      {/* Chart panel — fills the rest of the canvas. */}
      <div
        style={{
          display: 'flex',
          marginTop: 28,
          width: '100%',
          height: CHART_H,
          borderRadius: 16,
          backgroundColor: og.midnight,
          border: `1px solid ${og.border}`,
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {layout ? (
          <>
            <svg
              width={CHART_W}
              height={CHART_H}
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              // satori needs `display: flex` on the svg so it
              // participates in the parent flex flow without
              // throwing.
              style={{ display: 'flex' }}
            >
              <title>Candlestick chart</title>

              {/* Horizontal gridlines at the price quartiles.
                  Subtle gray (10% textSecondary alpha) — just enough
                  to read as a real chart, not a marketing card. */}
              {layout.priceTicks.map((t) => (
                <g key={`grid-${t.y}`}>
                  <line
                    x1={0}
                    x2={CHART_W - RIGHT_AXIS_W}
                    y1={t.y}
                    y2={t.y}
                    stroke={og.gridLine}
                    strokeWidth={1}
                  />
                </g>
              ))}

              {/* Volume overlay — semi-transparent bars in the
                  bottom slice. Matches the in-app
                  `scaleMargins.bottom: 0.3 + top: 0.78` setup. */}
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

              {/* Candles. Wick first so the body fill paints on
                  top — visually equivalent to lightweight-charts
                  default z-order. */}
              {layout.candles.map((c) => (
                <g key={`candle-${c.x}`}>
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

            {/* Text overlays — rendered as absolutely-positioned
                divs INSIDE the chart panel, NOT inside the SVG.
                satori (the engine behind ImageResponse) silently
                crashes the route when it encounters an SVG <text>
                element — the route returns ERR_EMPTY_RESPONSE with
                no logs, which cost a lot of debugging time. Divs
                use the loaded body/mono fonts and avoid the trap
                entirely. */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                top: (PRICE_TOP + PRICE_BOTTOM) / 2 - 60,
                display: 'flex',
                justifyContent: 'center',
                fontFamily: 'display',
                fontSize: 120,
                fontWeight: 700,
                color: 'rgba(196, 255, 0, 0.04)',
              }}
            >
              ${ticker}
            </div>
            {layout.priceTicks.map((t) => (
              <div
                key={`tick-${t.y}`}
                style={{
                  position: 'absolute',
                  left: CHART_W - RIGHT_AXIS_W + 8,
                  top: t.y - 8,
                  fontFamily: 'mono',
                  fontSize: 14,
                  color: og.textSecondary,
                  display: 'flex',
                }}
              >
                {formatAxisPrice(t.value)}
              </div>
            ))}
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
              fontSize: 22,
            }}
          >
            No trades yet — be the first
          </div>
        )}
      </div>
    </div>,
    {
      ...size,
      fonts,
      headers: { 'Cache-Control': OG_CACHE_CONTROL },
    },
  );
}

/**
 * Geometry for the candlestick + volume + axis layout. Mirrors the
 * in-app chart's three vertical regions:
 *   - Price plot: y in [PRICE_TOP, PRICE_BOTTOM]
 *   - Gap (a few px the in-app chart calls scale-margin)
 *   - Volume plot: y in [VOLUME_TOP, VOLUME_BOTTOM]
 *
 * Right margin (`RIGHT_AXIS_W`) is reserved for price tick labels.
 * Each candle gets a slot of `(CHART_W - RIGHT_AXIS_W) / N` px;
 * body width is 70% of the slot so candles touch but don't overlap,
 * matching the in-app barSpacing/minBarSpacing pair.
 */
function layoutChart(candles: PublicCandles['candles']) {
  const innerW = CHART_W - RIGHT_AXIS_W;

  // Pick the visible candle window + virtual slot count, mirroring
  // applyAutoZoom in stock-chart.tsx. The OG card has to look like
  // a screenshot of the real chart, so the same three regimes apply.
  const N = candles.length;
  let visible: PublicCandles['candles'];
  let totalSlots: number;
  let leftSlotIndex: number; // logical slot index of the first visible candle

  if (N >= MAX_VISIBLE) {
    visible = candles.slice(N - MAX_VISIBLE);
    totalSlots = MAX_VISIBLE + RIGHT_OFFSET;
    leftSlotIndex = 0;
  } else if (N >= SPARSE_THRESHOLD) {
    visible = candles;
    totalSlots = N + RIGHT_OFFSET;
    leftSlotIndex = 0;
  } else {
    // Sparse — center the cluster. SPARSE_THRESHOLD slots wide with
    // RIGHT_OFFSET breathing room on the right; remaining empty
    // slots split evenly left/right of the cluster.
    visible = candles;
    totalSlots = SPARSE_THRESHOLD + RIGHT_OFFSET;
    const emptySlots = SPARSE_THRESHOLD - N;
    leftSlotIndex = Math.floor(emptySlots / 2);
  }

  const slotW = innerW / totalSlots;
  const bodyHalfW = Math.max(MIN_BODY_HALF_W, Math.min(slotW * BODY_HALF_W_RATIO, MAX_BODY_HALF_W));

  // Price domain: pad by 4% above/below so candles don't sit flush
  // against the top + bottom edges. Same trick the in-app
  // autoScale + scaleMargins.top: 0.02 produces.
  const highs = visible.map((c) => c.high);
  const lows = visible.map((c) => c.low);
  const priceMaxRaw = Math.max(...highs);
  const priceMinRaw = Math.min(...lows);
  const priceRange = Math.max(1e-9, priceMaxRaw - priceMinRaw);
  const pricePad = priceRange * 0.04;
  const priceMax = priceMaxRaw + pricePad;
  const priceMin = priceMinRaw - pricePad;

  // Volume domain.
  const volMax = Math.max(1e-9, ...visible.map((c) => c.volume));

  const py = (price: number) =>
    PRICE_TOP +
    (PRICE_BOTTOM - PRICE_TOP) -
    ((price - priceMin) / (priceMax - priceMin)) * (PRICE_BOTTOM - PRICE_TOP);

  const vy = (volume: number) => {
    const h = (volume / volMax) * (VOLUME_BOTTOM - VOLUME_TOP);
    return { y: VOLUME_BOTTOM - h, h };
  };

  const laidOut = visible.map((c, i) => {
    const x = slotW * (leftSlotIndex + i + 0.5);
    const up = c.close >= c.open;
    const yOpen = py(c.open);
    const yClose = py(c.close);
    const bodyY = Math.min(yOpen, yClose);
    const bodyH = Math.max(1, Math.abs(yClose - yOpen));
    const wickY1 = py(c.high);
    const wickY2 = py(c.low);
    const v = vy(c.volume);
    return {
      x,
      up,
      bodyHalfW,
      bodyY,
      bodyH,
      wickY1,
      wickY2,
      volumeY: v.y,
      volumeH: v.h,
    };
  });

  // Five evenly-spaced price ticks across the price range, including
  // the bottom + top. Two-decimal precision when the span fits, four
  // for sub-penny ranges.
  const tickCount = 5;
  const priceTicks = Array.from({ length: tickCount }, (_, i) => {
    const t = i / (tickCount - 1);
    const value = priceMin + t * (priceMax - priceMin);
    return { value, y: py(value) };
  });

  return { candles: laidOut, priceMin, priceMax, priceTicks };
}

/**
 * Right-axis price formatter. Sub-penny stocks get 4 decimals so a
 * $0.0331 → $0.0367 move reads as two distinct ticks; higher-priced
 * stocks drop to 2 decimals. Mirrors the in-app chart's
 * `subPennyPriceFormat` { precision: 4 } + the formatPrice ladder.
 */
function formatAxisPrice(dollars: number): string {
  if (dollars >= 100) return `$${dollars.toFixed(0)}`;
  if (dollars >= 1) return `$${dollars.toFixed(2)}`;
  return `$${dollars.toFixed(4)}`;
}

/**
 * Branded fallback card for the per-stock OG when the API fetch
 * fails (env misconfig, network egress blocked from Vercel, stock
 * deleted between page render and OG fetch). Keeps the share looking
 * like a finance app instead of degrading to the favicon: faux candle
 * silhouettes against the chart grid, big $TICKER watermark, lime
 * "View on Stock Wars" CTA. Same visual family as the live card, so
 * a stream of shares (some live, some fallback) still reads cohesive.
 */
function FallbackCard({ ticker, logoSrc }: { ticker: string; logoSrc: string }): JSX.Element {
  // Deterministic faux candle series — same input → same picture so
  // refreshes don't flicker. Ten candles climbing right with mixed
  // up/down so the silhouette reads as a real chart, not a hero
  // illustration.
  const FAUX = [
    { id: 'c0', up: true, h: 0.55, wick: 0.7 },
    { id: 'c1', up: false, h: 0.4, wick: 0.55 },
    { id: 'c2', up: true, h: 0.5, wick: 0.62 },
    { id: 'c3', up: true, h: 0.66, wick: 0.78 },
    { id: 'c4', up: false, h: 0.42, wick: 0.5 },
    { id: 'c5', up: true, h: 0.7, wick: 0.82 },
    { id: 'c6', up: true, h: 0.78, wick: 0.88 },
    { id: 'c7', up: false, h: 0.6, wick: 0.7 },
    { id: 'c8', up: true, h: 0.82, wick: 0.92 },
    { id: 'c9', up: true, h: 0.92, wick: 1.0 },
  ];

  return (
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
        position: 'relative',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logoSrc} alt="Stock Wars" width={210} height={63} style={{ display: 'flex' }} />
        <div
          style={{
            display: 'flex',
            padding: '8px 18px',
            borderRadius: 9999,
            backgroundColor: `${og.lime}22`,
            color: og.lime,
            fontFamily: 'mono',
            fontSize: 22,
          }}
        >
          View on Stock Wars
        </div>
      </div>

      {/* Ticker hero */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          marginTop: 28,
        }}
      >
        <span
          style={{
            fontFamily: 'mono',
            fontSize: 22,
            color: og.textSecondary,
            letterSpacing: 4,
            textTransform: 'uppercase',
          }}
        >
          Stock
        </span>
        <span
          style={{
            fontFamily: 'display',
            fontSize: 140,
            fontWeight: 700,
            color: og.lime,
            lineHeight: 0.95,
            letterSpacing: -2,
          }}
        >
          ${ticker}
        </span>
      </div>

      {/* Faux chart panel */}
      <div
        style={{
          display: 'flex',
          marginTop: 24,
          width: '100%',
          flex: 1,
          borderRadius: 16,
          backgroundColor: og.midnight,
          border: `1px solid ${og.border}`,
          padding: 24,
          gap: 14,
          alignItems: 'flex-end',
          position: 'relative',
        }}
      >
        {/* Background gridlines */}
        <div
          style={{
            position: 'absolute',
            inset: 24,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          {['g0', 'g1', 'g2', 'g3'].map((id) => (
            <div
              key={id}
              style={{
                width: '100%',
                height: 1,
                backgroundColor: og.gridLine,
                display: 'flex',
              }}
            />
          ))}
        </div>
        {FAUX.map((c) => {
          const color = c.up ? og.up : og.down;
          const wickColor = c.up ? og.wickUp : og.wickDown;
          const bodyHeight = c.h * 200;
          const wickHeight = c.wick * 240;
          return (
            <div
              key={c.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                flex: 1,
                height: 240,
                justifyContent: 'flex-end',
                position: 'relative',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  bottom: 0,
                  width: 2,
                  height: wickHeight,
                  backgroundColor: wickColor,
                  display: 'flex',
                }}
              />
              <div
                style={{
                  width: '60%',
                  height: bodyHeight,
                  borderRadius: 2,
                  backgroundColor: color,
                  display: 'flex',
                  zIndex: 1,
                }}
              />
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          marginTop: 24,
          fontFamily: 'mono',
          fontSize: 22,
          color: og.lime,
        }}
      >
        <span>stockwars.app</span>
        <span style={{ color: og.textSecondary }}>13+ only · play money only</span>
      </div>
    </div>
  );
}
