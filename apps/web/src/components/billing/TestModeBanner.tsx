import type { FC } from 'react';

/**
 * Phase 7: hard-coded TEST MODE banner.
 *
 * Shown across the top of any payment surface when
 * `NEXT_PUBLIC_STRIPE_LIVE_MODE_ENABLED !== 'true'`. Removes itself
 * the moment that env var is flipped to live.
 *
 * Yellow background + black text is intentional — universally
 * recognizable warning treatment, distinct from the rest of the
 * dark/lime palette. The `⚠` glyph is one of the few places we
 * accept an emoji in the codebase (per Phase 7 spec): warning
 * iconography is universal and the alternatives are noisier.
 */
export const TestModeBanner: FC = () => {
  if (process.env.NEXT_PUBLIC_STRIPE_LIVE_MODE_ENABLED === 'true') return null;
  return (
    <div className="sticky top-0 z-40 bg-yellow-400 px-4 py-2 text-center text-sm font-medium text-black">
      ⚠ TEST MODE — Use Stripe test card 4242 4242 4242 4242 to simulate purchases. No real money
      will be charged.
    </div>
  );
};
