'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useMemo } from 'react';

/**
 * Top-level destinations in the (app) shell. Pathname matches against
 * this list determine whether the contextual back arrow renders.
 *
 * Children of these routes (e.g. `/s/[ticker]`, `/u/[username]`,
 * `/admin/reports`) are NOT in this list, so they get a back arrow.
 *
 * `/settings` is intentionally NOT here: it's reachable only from
 * the user-menu dropdown and has no persistent nav slot, so on
 * mobile (where the dropdown closes after navigation) the user
 * needs an explicit back affordance to leave the page.
 */
const TOP_LEVEL_ROUTES = [
  '/markets',
  '/portfolio',
  '/create',
  '/leaderboards',
  '/refer',
  '/admin',
] as const;

const FALLBACK_HOME = '/markets';

export type BackNavigation = {
  showBackButton: boolean;
  onBack: () => void;
};

/**
 * Decides whether a back arrow should render at the current route, and
 * provides the click handler. The handler walks browser history when
 * there's a same-origin referrer; otherwise it falls back to /markets
 * so a deep-linked arrival (e.g. a TikTok share landing on /s/X) sends
 * the visitor into the broader product instead of bouncing.
 */
export function useBackNavigation(): BackNavigation {
  const router = useRouter();
  const pathname = usePathname();

  const isTopLevel = useMemo(() => {
    if (!pathname) return true;
    return (TOP_LEVEL_ROUTES as readonly string[]).includes(pathname);
  }, [pathname]);

  const onBack = useCallback(() => {
    if (typeof window === 'undefined') {
      router.push(FALLBACK_HOME);
      return;
    }
    // Walk browser history whenever there is one. `document.referrer`
    // is unreliable inside Next.js client navigation (it only updates
    // on full document loads), so guarding on it forced legitimate
    // in-app back trips to fall through to /markets — losing the
    // user's actual previous page. `history.length` is the right
    // signal: if it's > 1, there IS a prior entry to pop. The
    // browser itself prevents `back()` from leaving the origin.
    if (window.history.length > 1) {
      router.back();
      return;
    }
    router.push(FALLBACK_HOME);
  }, [router]);

  return {
    showBackButton: !isTopLevel,
    onBack,
  };
}

export const __TEST_TOP_LEVEL_ROUTES = TOP_LEVEL_ROUTES;
