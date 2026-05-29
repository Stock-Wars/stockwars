import { colors } from './colors';

/**
 * Deterministic default stock-image generator.
 *
 *   - Pure: same `ticker` always returns the identical SVG string.
 *   - No I/O, no `Date.now()`, no random — the FNV-1a hash of the
 *     ticker is the only source of variation.
 *   - Runs in Node (api / OG render) and in the browser (inline SVG
 *     in `<StockImage />`). No `window`/`document`/`process` refs.
 *   - No external dependencies — string concatenation only, so the
 *     edge bundle stays small and the function is O(ticker.length).
 *
 * Style: a 100×100 rounded tile with a diagonal two-tone split and
 * the first 2 alphanumeric characters of the ticker rendered in
 * JetBrains Mono. The diagonal goes from top-left to bottom-right;
 * the lower-left triangle is the darker shadow color, the rest is
 * the lighter primary.
 */

/**
 * FNV-1a 32-bit. Tiny, fast, well-distributed for short inputs like
 * tickers. Returns an unsigned 32-bit integer. Picked over crypto
 * digests (async + overkill) or non-stable hashes (Math.random,
 * any timestamp-based scheme — we need byte-for-byte stability
 * across runtimes and across releases).
 */
function fnv1a(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Six on-brand pairs `[primary, shadow]`. Index = `hash % 6`.
 * Order is significant (changes invalidate every existing tile),
 * so don't reorder without a deliberate cache-busting plan.
 */
const PALETTES: ReadonlyArray<readonly [string, string]> = [
  [colors.primary, colors.primaryShadow], // lime — flagship
  [colors.goldAccent, colors.goldShadow], // gold
  [colors.success, colors.successShadow], // green
  [colors.danger, colors.dangerShadow], // red
  [colors.purple500, colors.purple700], // purple
  [colors.blue500, colors.blue700], // blue
] as const;

/**
 * Trim non-alphanumerics and uppercase, then take the first 2
 * chars. Single-character tickers double the letter so the tile
 * never reads as a single floating glyph. All-symbol tickers fall
 * back to `??` rather than rendering an empty tile.
 */
function letterPair(ticker: string): string {
  const cleaned = ticker.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  if (cleaned.length === 0) return '??';
  if (cleaned.length === 1) return cleaned + cleaned;
  return cleaned.slice(0, 2);
}

export type StockImageOptions = {
  /**
   * Logical SVG side length. The viewBox is hardcoded to 0 0 100 100,
   * but the outer `width`/`height` attributes use this value. Almost
   * every consumer should leave the default — the SVG is vector and
   * scales via CSS or wrapping element sizing.
   */
  size?: number;
  /**
   * Pass `false` for a hard-cornered tile. The default rounds at 12px
   * (matches the design-tokens `radius.md`).
   */
  rounded?: boolean;
};

/**
 * Build the SVG. Returns a complete `<svg>...</svg>` string ready to
 * embed inline OR base64-encode for a data URI.
 */
export function generateStockImageSvg(ticker: string, options: StockImageOptions = {}): string {
  const { size = 100, rounded = true } = options;
  const hash = fnv1a(ticker.toUpperCase());
  // `PALETTES[hash % PALETTES.length]` is always defined — TS just
  // can't see through the modulo when noUncheckedIndexedAccess is on.
  // The `!` is the simplest way to assert that without an extra
  // helper; the modulo guarantee is the canonical contract here.
  const palette = PALETTES[hash % PALETTES.length];
  if (!palette) throw new Error('palette index out of range');
  const [primary, shadow] = palette;
  const pair = letterPair(ticker);
  const cornerRadius = rounded ? 12 : 0;

  // Diagonal half: bottom-left triangle, vertices at (0,0), (0,100),
  // (100,100). Top-right triangle (the rest) is the primary fill
  // exposed by the rect underneath.
  //
  // Text uses `dominant-baseline="central"` (broadly supported in
  // every modern browser + the @vercel/og resvg renderer) so the
  // glyphs sit on the geometric center without per-font metrics
  // tweaks. The fill is `colors.background` (midnight) — same color
  // as the page background, which gives the letters maximum contrast
  // against any of the six bright primaries.
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${pair} stock tile">`,
    `<rect width="100" height="100" rx="${cornerRadius}" ry="${cornerRadius}" fill="${primary}"/>`,
    `<path d="M 0 0 L 0 100 L 100 100 Z" fill="${shadow}"/>`,
    `<text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-family="JetBrains Mono, ui-monospace, monospace" font-size="44" font-weight="700" fill="${colors.background}">${pair}</text>`,
    '</svg>',
  ].join('');
}

/**
 * Wrap the SVG in a base64 data URI so it can be plugged into an
 * `<img src=...>`. Base64 is safer than URL-encoding here because
 * SVGs contain `#`, quotes, and `<`/`>` that some renderers
 * (notably the Vercel OG runtime) handle inconsistently when
 * percent-encoded.
 */
export function generateStockImageDataUri(ticker: string, options: StockImageOptions = {}): string {
  const svg = generateStockImageSvg(ticker, options);
  const encoded =
    typeof Buffer !== 'undefined'
      ? Buffer.from(svg).toString('base64')
      : btoa(unescape(encodeURIComponent(svg)));
  return `data:image/svg+xml;base64,${encoded}`;
}

/**
 * Test-only exports — exposed via `index.ts` for unit tests so the
 * hash distribution + palette index logic can be asserted without
 * having to re-derive them inside the test.
 */
export const __TEST_HASH = fnv1a;
export const __TEST_PALETTES = PALETTES;
