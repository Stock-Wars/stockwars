/**
 * Resolve the absolute origin for a shareable URL.
 *
 * Two callers, two needs:
 *   - **Client-side** (Share button click handlers, modal previews,
 *     copy-to-clipboard): we want the URL the user sees in their
 *     address bar — `http://localhost:3000` in dev, the deployed
 *     origin in prod. Hardcoding `https://stockwars.app` here meant
 *     localhost shares pointed to prod. `window.location.origin` is
 *     the only thing that gets this right across environments.
 *   - **Server-side** (SSR generateMetadata, OG image responses):
 *     no `window`. Fall back to `NEXT_PUBLIC_APP_URL`, then
 *     localhost so dev SSR still produces working absolute URLs.
 *
 * The `client/server` split matters because Next App Router renders
 * Client Components on the server first (initial HTML) before
 * hydrating — calling `window.location.origin` directly during that
 * pre-hydration render throws ReferenceError. Use this helper inside
 * Client Components and the SSR fallback kicks in for the initial
 * pass; `useEffect` and event handlers see the real origin.
 */
export function siteOrigin(): string {
  if (typeof window !== 'undefined') return window.location.origin;
  return process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
}

/**
 * Server-only origin — for use inside Server Components,
 * `generateMetadata`, and Edge/Node OG route handlers. Never reads
 * `window`. Crash-loud if the env is misconfigured in prod is
 * preferable to silently emitting localhost links into share
 * messages.
 */
export function siteOriginServer(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';
}
