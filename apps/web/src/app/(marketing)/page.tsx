import { LandingPage } from '@/components/landing/landing-page';
import { ReferralLandingCapture } from '@/components/providers/referral-landing-capture';
import { Suspense } from 'react';

// Mounts client components (Clerk hooks) at runtime; skip prerender
// so the build doesn't crash when keys are absent.
export const dynamic = 'force-dynamic';

/**
 * Root page. The pre-launch waitlist gate (`NEXT_PUBLIC_PRODUCT_LAUNCHED`)
 * has been retired now that the product is live — every visitor lands on
 * the regular landing page. The `WaitlistPage` component is still on disk
 * under `components/waitlist/` if we ever want to put a temporary
 * waitlist back in front; just import and render it here behind whatever
 * gate makes sense at that point.
 *
 * Phase 6.5: `<ReferralLandingCapture />` reads the `?ref_landed=` and
 * `?wl_landed=` query params (set by the `/r/[code]` and `/w/[code]`
 * route handlers) and fires the corresponding PostHog event. It's
 * Suspense-wrapped because it depends on `useSearchParams`.
 */
export default function HomePage() {
  return (
    <>
      <Suspense fallback={null}>
        <ReferralLandingCapture />
      </Suspense>
      <LandingPage />
    </>
  );
}
