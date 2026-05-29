import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { colors as designColors } from '@stockwars/design-tokens';

/**
 * Phase 5: shared helpers for the OG image route handlers. Lives in
 * web/src/lib so all four handlers can pull fonts, brand colors, and
 * sparkline math from one place. Anything you only need in one
 * handler should stay in that handler — this file is for the things
 * every card uses.
 *
 * Runtime: nodejs. Edge would be nicer for cold-start latency but
 * Prisma 5.22 needs the Pg adapter to run at the edge and we're not
 * using Prisma here anyway (we fetch from the public API). Using
 * nodejs lets us read fonts off disk via fs/promises with zero
 * webpack-asset gymnastics — the fonts directory Jack added lives
 * outside `src/`, which keeps it simple but means edge bundling
 * would require a relocation we don't need to make right now.
 */

/** Brand palette, surfaced through one object so the handlers don't
 *  re-spell hex codes. Mirrors `@stockwars/design-tokens` 1:1 — the
 *  re-export exists so handlers don't have to know about the
 *  upstream package shape.
 *
 *  The chart-* values are the same constants the in-app chart
 *  (apps/web/src/lib/chart-theme.ts) feeds into lightweight-charts.
 *  Inlined rather than imported because chart-theme transitively
 *  imports the lightweight-charts package, which we don't want
 *  pulled into the OG node bundle. Keep the two in sync by hand.
 */
export const og = {
  lime: designColors.primary,
  midnight: designColors.background,
  surface: designColors.surface,
  surfaceElev: designColors.surfaceElev,
  border: designColors.border,
  textPrimary: designColors.textPrimary,
  textSecondary: designColors.textSecondary,
  up: designColors.success,
  down: designColors.danger,
  gold: designColors.goldAccent,
  // Wicks render one tone lighter than the body so they read as
  // distinct lines against the candle fill — without the contrast a
  // narrow wick disappears into the body color.
  wickUp: '#6EE7B7',
  wickDown: '#FCA5A5',
  // Volume bars live in the bottom slice of the chart at 40% alpha
  // (the `66` suffix on a 6-digit hex). Less saturated than the
  // candles so they recede instead of competing — mirrors the
  // in-app pump.fun-style overlay.
  volumeUp: `${designColors.success}66`,
  volumeDown: `${designColors.danger}66`,
  // Subtle grid line color, ~10% alpha textSecondary. Matches the
  // in-app `rgba(139, 146, 176, 0.1)` exactly.
  gridLine: 'rgba(139, 146, 176, 0.1)',
} as const;

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

/**
 * 9:16 portrait dimensions for the social-share asset. TikTok, IG
 * Stories, IG Reels, and Snap Stories all expect 1080×1920. The
 * mobile share flow requests this format when the target is one of
 * those platforms so the asset doesn't show up letterboxed.
 */
export const OG_VERTICAL_WIDTH = 1080;
export const OG_VERTICAL_HEIGHT = 1920;

/**
 * Cache headers for OG responses.
 *
 * Aggressive `no-store, no-cache` because user-visible reports
 * showed link previewers (and Next's own renderer cache) holding
 * onto stale OG images even with `max-age=0, must-revalidate`. The
 * combination here:
 *
 *   - `no-store` — tells CDN + browser to not write the response
 *     to any cache at all (stricter than max-age=0).
 *   - `no-cache` — defense-in-depth for caches that ignore
 *     no-store but honor no-cache.
 *   - `must-revalidate` — for any cache that ignored both above.
 *
 * Combined with the `?v=` URL cache-buster upstream + Next's
 * `dynamic = 'force-dynamic'` per-route, the OG image is
 * effectively always-fresh.
 */
export const OG_CACHE_CONTROL = 'no-store, no-cache, must-revalidate, max-age=0';
export const OG_CACHE_PARAMETRIC = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Time-bucket cache-buster appended to og:image URLs alongside the
 * data-derived hash. Even if the data hash hasn't moved, a fresh
 * minute-bucket means link previewers re-fetch. 60 seconds is the
 * pragmatic balance: short enough that "I just made a change but
 * the share still shows old data" doesn't happen, long enough that
 * a single share burst still hits the same URL key for caching.
 */
export function ogTimeBucket(intervalMs = 60_000): number {
  return Math.floor(Date.now() / intervalMs);
}

/**
 * Lazy-loaded font buffers. Read once per Node process, cached in
 * module scope so a hot path (a stock going viral and being shared
 * 1k times in 5 minutes) doesn't re-read the same file on every
 * invocation. The files Jack vendored live under `apps/web/fonts/`
 * so the paths below resolve from `process.cwd()` (Next runs the
 * web app from there in both dev and prod).
 */
let fontCache: {
  display: ArrayBuffer;
  body: ArrayBuffer;
  mono: ArrayBuffer;
} | null = null;

const FONT_PATHS = {
  // Jack vendored full Google Fonts packs. The 24pt Inter optical
  // size renders better at the body weights we use here than the
  // variable font (which would resolve to 14pt by default in
  // satori's text shaper).
  display: 'fonts/Space_Grotesk/static/SpaceGrotesk-Bold.ttf',
  body: 'fonts/Inter/static/Inter_24pt-Regular.ttf',
  mono: 'fonts/JetBrains_Mono/static/JetBrainsMono-Medium.ttf',
} as const;

export async function loadOgFonts(): Promise<{
  display: ArrayBuffer;
  body: ArrayBuffer;
  mono: ArrayBuffer;
}> {
  if (fontCache) return fontCache;
  const [display, body, mono] = await Promise.all([
    readFile(path.join(process.cwd(), FONT_PATHS.display)),
    readFile(path.join(process.cwd(), FONT_PATHS.body)),
    readFile(path.join(process.cwd(), FONT_PATHS.mono)),
  ]);
  fontCache = {
    display: display.buffer.slice(display.byteOffset, display.byteOffset + display.byteLength),
    body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
    mono: mono.buffer.slice(mono.byteOffset, mono.byteOffset + mono.byteLength),
  };
  return fontCache;
}

/** Format basis points as a percent string with a `+`/`-` prefix. */
export function formatBps(bps: number): string {
  const pct = bps / 100;
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

/** Centi-cents → display string. Mirrors api-client `formatPrice` but
 *  inlined so the OG bundle doesn't pull in the whole api-client. */
export function formatPriceCenti(centiCents: bigint | string): string {
  const big = typeof centiCents === 'bigint' ? centiCents : BigInt(centiCents);
  const abs = big < 0n ? -big : big;
  const sign = big < 0n ? '-' : '';
  if (abs >= 1_000_000n) {
    const dollars = abs / 10_000n;
    return `${sign}$${dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }
  if (abs >= 10_000n) {
    const cents = abs / 100n;
    return `${sign}$${(cents / 100n).toString()}.${(cents % 100n).toString().padStart(2, '0')}`;
  }
  return `${sign}$0.${abs.toString().padStart(4, '0')}`;
}

/** Cents → display string. Compact mode for the ≥ $10K range. */
export function formatCents(cents: bigint | string, opts: { compact?: boolean } = {}): string {
  const big = typeof cents === 'bigint' ? cents : BigInt(cents);
  const negative = big < 0n;
  const abs = negative ? -big : big;
  const sign = negative ? '-' : '';
  if (opts.compact) {
    const wholeNum = Number(abs / 100n);
    if (wholeNum >= 1_000_000_000) return `${sign}$${(wholeNum / 1_000_000_000).toFixed(1)}B`;
    if (wholeNum >= 1_000_000) return `${sign}$${(wholeNum / 1_000_000).toFixed(1)}M`;
    if (wholeNum >= 10_000) return `${sign}$${(wholeNum / 1_000).toFixed(1)}K`;
  }
  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}

/**
 * Hand-rolled SVG path string for a sparkline (line only). Kept
 * for compatibility with the trade-win and leaderboard-rank OG
 * cards that still want a thin line decoration.
 */
export function sparklinePath(
  points: Array<{ t: number; p: number }>,
  width: number,
  height: number,
  pad = 4,
): string | null {
  if (points.length <= 1) return null;
  const xs = points.map((pt) => pt.t);
  const ys = points.map((pt) => pt.p);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const xSpan = Math.max(1, maxX - minX);
  const ySpan = Math.max(1, maxY - minY);
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  const px = (t: number) => pad + ((t - minX) / xSpan) * innerW;
  const py = (p: number) =>
    maxY === minY ? height / 2 : pad + innerH - ((p - minY) / ySpan) * innerH;
  let d = '';
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    d += `${i === 0 ? 'M' : 'L'}${px(pt.t).toFixed(1)} ${py(pt.p).toFixed(1)} `;
  }
  return d.trim();
}

/**
 * Full chart geometry for the per-stock OG card — line, filled
 * area underneath, min/max marker positions, and the rightmost
 * point so the card can drop a price dot at the tip of the line.
 *
 * The area path closes back along the bottom edge so the gradient
 * fill (lineColor → transparent) reads as a real finance-app
 * chart instead of a bare polyline. We render the gradient via
 * an inline `<linearGradient>` in the SVG `<defs>`; satori (the
 * engine behind ImageResponse) supports that without extra
 * config.
 *
 * Returns `null` only when there's literally nothing to draw
 * (≤1 point). With 2+ points we always render — even a flat line
 * is more informative than empty space, and the lower threshold
 * means new stocks aren't stuck with the placeholder card.
 */
export function chartGeometry(
  points: Array<{ t: number; p: number }>,
  width: number,
  height: number,
  pad = 8,
): {
  line: string;
  area: string;
  minPoint: { x: number; y: number; value: number };
  maxPoint: { x: number; y: number; value: number };
  lastPoint: { x: number; y: number; value: number };
  firstPoint: { x: number; y: number; value: number };
} | null {
  if (points.length <= 1) return null;
  const xs = points.map((pt) => pt.t);
  const ys = points.map((pt) => pt.p);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const xSpan = Math.max(1, maxX - minX);
  // Allow zero ySpan: a flat line should sit in the middle of the
  // box rather than divide-by-zero out to NaN.
  const flat = maxY === minY;
  const ySpan = flat ? 1 : maxY - minY;
  const innerW = width - 2 * pad;
  const innerH = height - 2 * pad;
  const px = (t: number) => pad + ((t - minX) / xSpan) * innerW;
  const py = (p: number) => (flat ? height / 2 : pad + innerH - ((p - minY) / ySpan) * innerH);

  // Line path (M to first, L to each subsequent).
  let line = '';
  let firstX = 0;
  let lastX = 0;
  let lastY = 0;
  let firstY = 0;
  let minIdx = 0;
  let maxIdx = 0;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    const x = px(pt.t);
    const y = py(pt.p);
    if (i === 0) {
      line += `M${x.toFixed(1)} ${y.toFixed(1)} `;
      firstX = x;
      firstY = y;
    } else {
      line += `L${x.toFixed(1)} ${y.toFixed(1)} `;
    }
    lastX = x;
    lastY = y;
    if (pt.p === minY) minIdx = i;
    if (pt.p === maxY) maxIdx = i;
  }

  // Area path: same line, then close along the bottom edge of the
  // box and back to the start. The bottom edge sits at `height` so
  // the gradient fades all the way to the floor.
  const bottomY = height;
  const area = `${line}L${lastX.toFixed(1)} ${bottomY} L${firstX.toFixed(1)} ${bottomY} Z`;

  const minPt = points[minIdx];
  const maxPt = points[maxIdx];
  const last = points[points.length - 1];
  const first = points[0];
  if (!minPt || !maxPt || !last || !first) return null;

  return {
    line: line.trim(),
    area,
    minPoint: { x: px(minPt.t), y: py(minPt.p), value: minPt.p },
    maxPoint: { x: px(maxPt.t), y: py(maxPt.p), value: maxPt.p },
    lastPoint: { x: lastX, y: lastY, value: last.p },
    firstPoint: { x: firstX, y: firstY, value: first.p },
  };
}

/** Cents (integer) → display string, like `formatPriceCenti` but
 *  for plain integer-cents inputs. The chart axis labels feed off
 *  this so we don't pull centi-cent precision into the OG bundle. */
export function formatCentsInline(cents: number): string {
  // Reuse the BigInt helper by promoting first — keeps the format
  // ladder identical to the headline price.
  return formatPriceCenti(BigInt(Math.round(cents)) * 100n);
}

/** Resolve the API base URL for server-side OG fetches. Uses the
 *  `NEXT_PUBLIC_API_URL` env that the rest of the web app already
 *  uses — keeps deploy config in one place. */
export function apiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
}

/**
 * Brand logo loaders for satori. Returns base64 data URLs so the
 * `<img>` tag inside `ImageResponse` can embed the asset without an
 * outbound HTTP fetch (which would fail in the OG runtime — satori
 * doesn't follow relative paths).
 *
 * Two variants matching the on-disk files:
 *   - `horizontal` — full lockup (mark + "Stock Wars"). Use in the
 *     wide top-left slot of OG cards where there's room for the
 *     wordmark to read at thumbnail sizes.
 *   - `mark` — just the candle cross. Use in tighter slots
 *     (badge corners, square cards).
 *
 * `social` variants have padding tuned for off-platform thumbnails
 * (iMessage rich preview, X card, etc.) — so we always pick those
 * for OG cards specifically. Cached per process.
 */
const logoCache: { horizontal: string | null; mark: string | null } = {
  horizontal: null,
  mark: null,
};

async function readLogoAsDataUrl(relativePath: string): Promise<string> {
  const buf = await readFile(path.join(process.cwd(), 'public', 'logo', relativePath));
  return `data:image/png;base64,${buf.toString('base64')}`;
}

export async function ogLogoHorizontal(): Promise<string> {
  if (logoCache.horizontal) return logoCache.horizontal;
  // PNG (not SVG) because satori's SVG support doesn't render the
  // text node in the horizontal logo correctly — the mark renders
  // but the "Stock Wars" wordmark falls back to the loaded fonts at
  // a different baseline. The 2x PNG is pre-rasterized so it lands
  // pixel-perfect at OG dimensions.
  logoCache.horizontal = await readLogoAsDataUrl('stockwars-logo-horizontal-social.png');
  return logoCache.horizontal;
}

export async function ogLogoMark(): Promise<string> {
  if (logoCache.mark) return logoCache.mark;
  logoCache.mark = await readLogoAsDataUrl('stockwars-mark-social-1024.png');
  return logoCache.mark;
}

/** Helper that always returns an `ImageResponse`-friendly font set. */
export async function ogFonts() {
  const fonts = await loadOgFonts();
  // satori (the engine behind ImageResponse) accepts ArrayBuffer or
  // Uint8Array. We pass ArrayBuffer; the cast keeps TypeScript happy
  // when the consumer only types the satori-side `Buffer | ArrayBuffer`.
  return [
    { name: 'display', data: fonts.display, weight: 700 as const, style: 'normal' as const },
    { name: 'body', data: fonts.body, weight: 400 as const, style: 'normal' as const },
    { name: 'mono', data: fonts.mono, weight: 500 as const, style: 'normal' as const },
  ];
}
