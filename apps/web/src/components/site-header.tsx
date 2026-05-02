'use client';

import { NotificationBell } from '@/components/notifications/NotificationBell';
import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { useUser } from '@clerk/nextjs';
import Link from 'next/link';

/**
 * Visible auth controls.
 *
 *   - Anonymous (no Clerk session) → "Sign up" → `/sign-up`.
 *   - Active guest (synthetic `guest_` email) → same `/sign-up`
 *     destination. The shell on that page stamps a signed pending-
 *     merge cookie + signs out, then Clerk's hosted form renders,
 *     and the auth middleware auto-merges the guest's data onto
 *     the new account on first authenticated request.
 *   - Claimed (real email) → no auth button.
 *
 * Pre-load shows the buttons immediately; the not-yet-loaded state
 * counts as "show button" so first paint isn't blank.
 */
export function SiteHeader() {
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
          <Link href="/app" className="hover:text-brand-textPrimary">
            Portfolio
          </Link>
          <Link href="/stocks" className="hover:text-brand-textPrimary">
            Markets
          </Link>
          <Link href="/leaderboards" className="hover:text-brand-textPrimary">
            Leaderboards
          </Link>
          <Link href="/stocks/create" className="hover:text-brand-textPrimary">
            Create stock
          </Link>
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
          ) : null}
          {/* Bell hides itself for guests via the inner isSignedIn check. */}
          <NotificationBell />
          <Link
            href="/settings"
            className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
          >
            Settings
          </Link>
        </div>
      </div>
    </header>
  );
}
