'use client';

import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { useUser } from '@clerk/nextjs';
import Link from 'next/link';

/**
 * Landing-page header. Mirrors SiteHeader's auth gating so a claimed
 * user who clicks the Stock Wars logo back to `/` doesn't see
 * Log in / Sign up CTAs that just bounce them to `/app`.
 *
 *   - Anonymous → "Sign up" → `/sign-up`
 *   - Active guest → same `/sign-up`. The shell on that page
 *     preserves their balance + trades via the pending-merge
 *     cookie + auth-middleware auto-merge.
 *   - Claimed → Settings link only.
 */
export function LandingHeader() {
  const { user, isLoaded } = useUser();
  const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;
  const isClaimedUser =
    isLoaded && Boolean(user) && primaryEmail !== null && !primaryEmail.startsWith('guest_');
  const showAuthButton = !isClaimedUser;

  return (
    <header className="border-b border-border">
      <div className="container flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center" aria-label="Stock Wars home">
          <Wordmark variant="horizontal" height={40} />
        </Link>
        <nav className="hidden items-center gap-6 text-sm text-brand-textSecondary md:flex">
          <span>Markets</span>
          <span>Leaderboard</span>
          <span>How it works</span>
        </nav>
        <div className="flex items-center gap-3">
          {showAuthButton ? (
            <>
              <Link
                href="/log-in"
                className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime"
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
            <Link
              href="/settings"
              className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
            >
              Settings
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
