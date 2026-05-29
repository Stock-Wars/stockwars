'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useRef } from 'react';

/**
 * Phase 6.5: deferred-capture pattern for the referral landing route
 * handlers. Server-side route handlers can't reach the browser SDK,
 * so `/r/[code]` and `/w/[code]` redirect to `/?ref_landed=<code>`
 * (in-app referrals) or `/?wl_landed=<code>` (pre-launch waitlist
 * referrals). On mount this component reads the flags, fires the
 * matching PostHog event, then strips the params via
 * `history.replaceState` so a refresh / share doesn't double-fire.
 *
 * One-shot per browser navigation — `firedRef` guards against React
 * Strict Mode's double effect.
 */
export function ReferralLandingCapture() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const posthog = usePostHog();
  const firedRef = useRef(false);

  useEffect(() => {
    if (firedRef.current) return;
    if (!posthog) return;
    const refCode = searchParams?.get('ref_landed');
    const wlCode = searchParams?.get('wl_landed');
    if (!refCode && !wlCode) return;

    if (refCode) {
      posthog.capture('referral_link_clicked', { code: refCode });
    }
    if (wlCode) {
      posthog.capture('waitlist_referral_landed', { code: wlCode });
    }

    // Strip the deferred-capture params so a refresh or share doesn't
    // re-fire. Preserve any other query params the user might be
    // looking at by rebuilding from the current URLSearchParams minus
    // our two keys.
    const next = new URLSearchParams(searchParams?.toString() ?? '');
    next.delete('ref_landed');
    next.delete('wl_landed');
    const qs = next.toString();
    const cleaned = qs ? `${pathname}?${qs}` : pathname;
    window.history.replaceState(null, '', cleaned);
    firedRef.current = true;
  }, [posthog, searchParams, pathname]);

  return null;
}
