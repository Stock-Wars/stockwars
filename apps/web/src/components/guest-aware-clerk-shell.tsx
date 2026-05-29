'use client';

import { OrbitLoaderInline } from '@/components/orbit-loader';
import { setPendingGuestMergeToken } from '@/lib/pending-guest-merge';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useClerk, useUser } from '@clerk/nextjs';
import { useEffect, useRef } from 'react';

/**
 * Shell that wraps Clerk's hosted `<SignUp />` and `<SignIn />` forms.
 *
 * The complication: Clerk's components refuse to render when there's
 * already an active session — they auto-redirect to
 * `fallbackRedirectUrl`. That's correct for claimed users (they
 * shouldn't be on signup anymore) but dead-ends GUESTS who hit the
 * page from the header.
 *
 * Old behavior was to sign the guest out and reload, which made the
 * form render — but it also orphaned the guest's Postgres data
 * (balance, trades, holdings) on the now-inaccessible row. The new
 * Clerk user post-signup got a fresh $10k account.
 *
 * Phase 5 follow-up adds a server-set signed cookie before the
 * sign-out. The cookie carries the guest's Postgres user id; on
 * first authenticated request after the new sign-up the auth
 * middleware reads + verifies it and runs `mergeAccounts` to
 * transfer everything onto the new account. Net effect: Clerk's
 * hosted form is the entire signup UX, and progress is preserved
 * automatically.
 */
export function GuestAwareClerkShell({ children }: { children: React.ReactNode }) {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const api = useAuthedApi();
  // Guard against double-firing the sign-out chain. React strict mode +
  // the redirectUrl re-render can both trigger the effect; without the
  // ref we'd hit `markPendingGuestMerge` twice (harmless — same cookie
  // overwritten) but also call signOut twice (gets messy mid-redirect).
  const startedRef = useRef(false);

  const isGuest = user?.primaryEmailAddress?.emailAddress?.startsWith('guest_') ?? false;
  const needsSignOut = isLoaded && Boolean(user) && isGuest;

  useEffect(() => {
    if (!needsSignOut) return;
    if (startedRef.current) return;
    startedRef.current = true;
    void (async () => {
      try {
        // Mint the token BEFORE signing out — the new (claimed)
        // account will hand it back via consumeGuestMerge on first
        // page load. Token in localStorage survives the Clerk
        // sign-out + reload + sign-up dance, while the same-origin
        // cookie can't (api-client uses credentials: 'omit' so
        // cookies don't ride along on cross-origin fetches in dev).
        const { token } = await api.markPendingGuestMerge();
        setPendingGuestMergeToken(token);
      } catch (err) {
        // Failure here = no auto-merge will fire. The user can be
        // manually merged later via /api/admin/merge-accounts. We
        // continue signing out either way — refusing to sign out
        // would leave them stuck on the Clerk form that won't render
        // for an active session.
        console.warn('[stockwars] markPendingGuestMerge failed', err);
      }
      await signOut({
        redirectUrl: typeof window !== 'undefined' ? window.location.pathname : '/',
      });
    })();
  }, [needsSignOut, signOut, api]);

  if (!isLoaded || needsSignOut) {
    return <OrbitLoaderInline />;
  }
  return <>{children}</>;
}
