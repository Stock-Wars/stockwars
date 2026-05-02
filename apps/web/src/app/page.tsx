import { LandingPage } from '@/components/landing/landing-page';
import { WaitlistPage } from '@/components/waitlist/waitlist-page';

// Mounts client components (Clerk hooks) at runtime; skip prerender
// so the build doesn't crash when keys are absent and so the flag
// is read from the runtime env.
export const dynamic = 'force-dynamic';

/**
 * Pre-launch root: waitlist by default, normal landing once the
 * product is live. Flip NEXT_PUBLIC_PRODUCT_LAUNCHED=true to swap
 * surfaces with no URL changes; /app continues to host the actual
 * product regardless. Claimed users hitting / are redirected to
 * /app from inside <WaitlistPage /> via a client-side hop.
 */
export default function HomePage() {
  const launched = process.env.NEXT_PUBLIC_PRODUCT_LAUNCHED === 'true';
  return launched ? <LandingPage /> : <WaitlistPage />;
}
