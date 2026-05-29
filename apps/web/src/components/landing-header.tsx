'use client';

import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { DURATIONS, EASES } from '@/lib/motion';
import { useUser } from '@clerk/nextjs';
import { motion, useScroll, useTransform } from 'framer-motion';
import Link from 'next/link';

/**
 * Landing-page header. Mirrors SiteHeader's auth gating so a claimed
 * user who clicks the Stock Wars logo back to `/` doesn't see
 * Log in / Sign up CTAs that just bounce them to `/markets`.
 *
 *   - Anonymous → "Sign up" → `/sign-up`
 *   - Active guest → same `/sign-up`. The shell on that page
 *     preserves their balance + trades via the pending-merge
 *     cookie + auth-middleware auto-merge.
 *   - Claimed → Open app + Settings.
 *
 * Sticky and translucent: as the page scrolls past the hero the
 * header background fades from transparent to a heavy backdrop-blur
 * surface tone. Done via `useScroll` + `useTransform` (motion-value
 * driven, no setState, so React doesn't re-render every scroll
 * frame).
 */
export function LandingHeader() {
  const { user, isLoaded } = useUser();
  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;
  const isClaimedUser =
    isLoaded && Boolean(user) && primaryEmail !== null && !primaryEmail.startsWith('guest_');
  const showAuthButton = !isClaimedUser;

  const { scrollY } = useScroll();
  // Background opacity ramps from 0 (top of page) to ~0.85 once the
  // user has scrolled ~80px. Keeps the header invisible over the
  // hero, then materializes a real surface for the deeper sections.
  const bgAlpha = useTransform(scrollY, [0, 80], [0, 0.85]);
  const borderAlpha = useTransform(scrollY, [0, 80], [0, 1]);

  return (
    <motion.header
      style={{
        backgroundColor: useTransform(bgAlpha, (a) => `rgba(10, 14, 26, ${a})`),
        borderBottomColor: useTransform(borderAlpha, (a) => `rgba(37, 43, 66, ${a})`),
      }}
      className="sticky top-0 z-30 border-b backdrop-blur"
    >
      <div className="container flex h-16 items-center justify-between">
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATIONS.slow, ease: EASES.bouncy }}
        >
          <Link href="/" className="flex items-center" aria-label="Stock Wars home">
            <Wordmark variant="horizontal" height={40} />
          </Link>
        </motion.div>
        {/* Header nav scrolls to landing-page anchors instead of
            navigating to the live app. The landing page is a
            self-contained sales pitch — clicking "Markets" should
            scroll the visitor to the top-stocks rail below, not
            yank them out of the conversion funnel. The previous
            "Leaderboards" slot pointed at /leaderboards, but that
            route is auth-gated by the (app) shell and bounces a
            signed-out visitor — so the link visibly broke for
            anyone reading the marketing page. Replaced with the
            in-page "Quick start" anchor, which always works. */}
        <nav className="hidden items-center gap-6 text-sm text-brand-textSecondary md:flex">
          <a href="#top-stocks" className="transition-colors hover:text-brand-textPrimary">
            Markets
          </a>
          <a href="#how-it-works" className="transition-colors hover:text-brand-textPrimary">
            How it works
          </a>
          <a href="#quick-start" className="transition-colors hover:text-brand-textPrimary">
            Quick start
          </a>
        </nav>
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DURATIONS.slow, ease: EASES.bouncy, delay: 0.1 }}
          className="flex items-center gap-3"
        >
          {showAuthButton ? (
            <>
              <Link
                href="/log-in"
                className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-lime"
              >
                Log in
              </Link>
              <Link href="/sign-up">
                <Button size="sm" className="rounded-full font-display">
                  Sign up
                </Button>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/markets"
                className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-lime"
              >
                Open app
              </Link>
              <Link
                href="/settings"
                className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-textPrimary"
              >
                Settings
              </Link>
            </>
          )}
        </motion.div>
      </div>
    </motion.header>
  );
}
