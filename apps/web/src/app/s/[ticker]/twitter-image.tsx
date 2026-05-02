// Twitter Card image for /s/[ticker]. Same render as the OG card —
// X uses `summary_large_image` at the same 1200×630 ratio so
// duplicating the renderer would just be drift bait. Forwarding
// the `revalidate` export keeps Next from caching this surface
// either, matching opengraph-image's freshness.
export {
  default,
  runtime,
  revalidate,
  alt,
  size,
  contentType,
} from './opengraph-image';
