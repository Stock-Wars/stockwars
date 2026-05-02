import Image from 'next/image';

/**
 * Shared brand mark for navigation surfaces. Two variants:
 *   - `variant="horizontal"` — full lockup (mark + "Stock Wars"
 *     wordmark). Use anywhere there's room for a wide logo: site
 *     header, auth pages, marketing.
 *   - `variant="mark"` — just the candle mark. Use in tight slots
 *     (mobile compact, dense toolbars) where the horizontal lockup
 *     would crowd neighboring controls.
 *
 * Both render via next/image so Next handles the responsive
 * srcset + caching. The asset itself is an SVG (vector, infinite
 * resolution), so the `width`/`height` props just set the layout
 * box — the rendered pixels are crisp at every density.
 *
 * Files live under `apps/web/public/logo/` — the social-tuned
 * variants (`-social`) are reserved for OG/share cards because
 * they have padding tuned for off-platform thumbnails. Don't
 * import those here; use the on-platform versions for in-app UI.
 */
export function Wordmark({
  variant = 'horizontal',
  height = 40,
  className,
}: {
  variant?: 'horizontal' | 'mark';
  height?: number;
  className?: string;
}) {
  if (variant === 'mark') {
    // Square aspect — width === height keeps the candle cross
    // centered inside whatever flex slot the parent provides.
    return (
      <Image
        src="/logo/stockwars-mark.svg"
        alt="Stock Wars"
        width={height}
        height={height}
        priority
        className={className}
      />
    );
  }
  // Horizontal lockup viewBox is 1600×480 → 10:3 aspect ratio.
  // Compute width from the requested height so the layout box
  // stays proportional; consumers pass `height` to anchor against
  // surrounding text size (e.g. a 16 px font line gets ~20–28 px
  // height to read as a peer, not a banner).
  const width = Math.round(height * (1600 / 480));
  return (
    <Image
      src="/logo/stockwars-logo-horizontal.svg"
      alt="Stock Wars"
      width={width}
      height={height}
      priority
      className={className}
    />
  );
}
