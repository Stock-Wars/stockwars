'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';

/**
 * Manual pageview capture for the App Router. Next 14's App Router
 * doesn't emit the route-change events `posthog-js`'s built-in
 * `capture_pageview` hooks into, so we fire `$pageview` here on
 * every (pathname, searchParams) change.
 *
 * Mounted INSIDE a Suspense boundary because `useSearchParams` opts
 * the route into client-side bailout. Excludes `/admin*` so admin
 * activity doesn't pollute product analytics — it's an operational
 * surface, not a product surface.
 */
export function PostHogPageview() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const posthog = usePostHog();

  useEffect(() => {
    if (!posthog || !pathname) return;
    if (pathname.startsWith('/admin')) return;
    let url = window.origin + pathname;
    const qs = searchParams?.toString();
    if (qs) url += `?${qs}`;
    posthog.capture('$pageview', { $current_url: url });
  }, [pathname, searchParams, posthog]);

  return null;
}
