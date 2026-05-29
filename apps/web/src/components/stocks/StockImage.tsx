import { cn } from '@/lib/utils';
import { isVipStockPalette } from '@stockwars/config';
import { generateStockImageSvg } from '@stockwars/design-tokens';
import type { CSSProperties } from 'react';

export type StockImageProps = {
  /** Stock ticker. Drives the deterministic default tile when no
   *  custom branding is set. */
  ticker: string;
  /** Optional VIP custom upload. When provided, supersedes the
   *  default tile. */
  customImageUrl?: string | null;
  /** Phase 7 VIP custom branding — curated color pair from
   *  vip-cosmetics.ts. Takes precedence over the deterministic tile
   *  but BELOW customImageUrl (image upload always wins if present).
   *  When no image is uploaded, primary drives the tile background
   *  and accent drives the abbreviation text — two shades of the
   *  same color family. When an image IS uploaded, the colors don't
   *  influence this component at all (the picked color drives the
   *  display name elsewhere — see stockNameColor). Server-side
   *  validation guarantees the values are in the curated set; this
   *  component re-validates defensively in case state drifts. */
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
  /** Pixel side length. Defaults to 48 — sized for inline list
   *  avatars; bump up for hero usage (96+) and OG cards (360). */
  size?: number;
  /** Pass `false` to drop the rounded corners. */
  rounded?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Alt text override for screen readers. Defaults to a
   *  ticker-based label. */
  alt?: string;
};

/**
 * The single component used everywhere a stock image renders.
 *
 *   - Custom image present → renders an `<img>` from the provided URL.
 *   - Phase 7 VIP custom branding (curated color pair, no image)
 *     → renders a flat tile with the primary color as background and
 *     the accent color as the 2-letter abbreviation — two shades of
 *     the same color family.
 *   - Otherwise → renders the deterministic geometric tile inline as
 *     SVG (no network round-trip, crisp at every size, identical
 *     bytes across re-renders / SSR / OG generation).
 *
 * The deterministic-SVG path uses `dangerouslySetInnerHTML` because
 * the SVG bytes come from `generateStockImageSvg`, which only sees
 * the already-validated ticker. The custom-branding path uses React
 * children (no dangerouslySetInnerHTML) since we control every
 * element it inserts.
 */
export function StockImage({
  ticker,
  customImageUrl,
  customColorPrimary,
  customColorAccent,
  size = 48,
  rounded = true,
  className,
  style,
  alt,
}: StockImageProps) {
  const ariaLabel = alt ?? `${ticker} stock image`;
  const cornerClass = rounded ? 'rounded-xl' : '';

  if (customImageUrl) {
    return (
      <img
        src={customImageUrl}
        alt={ariaLabel}
        width={size}
        height={size}
        className={cn(cornerClass, 'object-cover', className)}
        style={style}
      />
    );
  }

  // Phase 7 custom-branding tile, no image: the curated palette is a
  // [primary, accent] pair where primary drives the tile background
  // and accent drives the abbreviation text — two shades of the same
  // color family read as a single coherent brand mark. Server-side
  // validation already gated writes; we re-validate here so a stale
  // row from a future palette update doesn't render off-brand.
  const validPalette =
    customColorPrimary &&
    customColorAccent &&
    isVipStockPalette(customColorPrimary, customColorAccent);
  if (validPalette) {
    return (
      <span
        role="img"
        aria-label={ariaLabel}
        className={cn('inline-flex shrink-0 items-center justify-center', cornerClass, className)}
        style={{
          width: size,
          height: size,
          backgroundColor: customColorPrimary,
          ...style,
        }}
      >
        <span
          className="font-mono font-semibold"
          style={{ fontSize: Math.round(size * 0.36), color: customColorAccent }}
        >
          {ticker.slice(0, 2)}
        </span>
      </span>
    );
  }

  const svg = generateStockImageSvg(ticker, { size, rounded });
  return (
    <span
      role="img"
      aria-label={ariaLabel}
      className={cn('inline-block shrink-0', className)}
      style={{ width: size, height: size, ...style }}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: SVG bytes are produced by a pure function from a validated ticker; no user content is interpolated
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

/**
 * Companion helper: returns the picked primary color when an image is
 * uploaded — the spec is "color = text color when there's an image,
 * two-shade tile when there isn't". Renderers that show the stock's
 * display name next to its tile call this to optionally tint the
 * heading. Returns null when there's no image OR no valid palette,
 * which means the caller keeps its default text color.
 */
export function stockNameColor(opts: {
  customImageUrl?: string | null;
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
}): string | null {
  if (!opts.customImageUrl) return null;
  if (!opts.customColorPrimary || !opts.customColorAccent) return null;
  if (!isVipStockPalette(opts.customColorPrimary, opts.customColorAccent)) return null;
  return opts.customColorPrimary;
}
