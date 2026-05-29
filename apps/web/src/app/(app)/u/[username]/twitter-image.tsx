// Twitter Card image for /u/[username]. Same render as the OG card.
// `revalidate` forwarded so X's card cache doesn't hold stale
// stats either.
export {
  default,
  runtime,
  revalidate,
  alt,
  size,
  contentType,
} from './opengraph-image';
