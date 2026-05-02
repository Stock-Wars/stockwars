// Default Twitter Card image. Mirrors the OG fallback so X
// renders a `summary_large_image` card for any route that doesn't
// drop its own `twitter-image.tsx` sibling. Re-exporting the OG
// generator keeps both platforms identical without duplication.
export { default, runtime, alt, size, contentType } from './opengraph-image';
