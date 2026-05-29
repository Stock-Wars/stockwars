'use client';

import { ClaimPromptModal } from '@/components/claim-prompt-modal';
import { rememberAccount } from '@/lib/known-accounts';
import { takePendingGuestMergeToken } from '@/lib/pending-guest-merge';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import { ApiError, type MeResponse, type PortfolioResponse } from '@stockwars/api-client';
import { useRouter } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

/**
 * Single-flight retry around the two transient post-signup races (401
 * before the JWT propagates to the API verifier, 500 from the auth
 * middleware while Clerk's management API is briefly inconsistent on
 * the just-created user). Same pattern that lived in `<AppShell />`
 * before the Phase 8 shell refactor — pulled up here so it covers
 * every (app) page, not just /portfolio.
 */
async function callWithAuthRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [200, 400, 800];
  for (let i = 0; i <= delays.length; i++) {
    try {
      return await fn();
    } catch (err) {
      const isTransient =
        err instanceof ApiError && (err.status === 401 || err.status === 500) && i < delays.length;
      if (!isTransient) throw err;
      await new Promise((r) => setTimeout(r, delays[i]));
    }
  }
  throw new Error('callWithAuthRetry exhausted');
}

export type AppSessionState =
  | { kind: 'auth-loading' }
  | { kind: 'unauthed' }
  | { kind: 'loading'; user: null; portfolio: null }
  | { kind: 'ready'; user: MeResponse['user']; portfolio: PortfolioResponse }
  | { kind: 'error'; message: string };

type AppSessionContextValue = {
  state: AppSessionState;
  reload: () => Promise<void>;
  /**
   * Phase 4a: apply an optimistic cash-balance delta to the portfolio
   * snapshot held by this provider. Used by the trade panel to debit
   * cash on a BUY (or credit on a SELL) the instant the user clicks
   * the button, before the server response lands.
   *
   * netWorthCents is recomputed from the new cash + the (unchanged)
   * holdingsValueCents — net worth drifts by at most the fee delta
   * until the next reload reconciles, which is acceptable for a
   * sub-second optimistic window.
   *
   * Holdings array is NOT patched: the trader's TradePanel renders
   * its own optimistic holding via the `last` trade response, and
   * the canonical sessionReload that follows the API success/fail
   * pulls the authoritative shape into the global chrome.
   *
   * No-op when state isn't 'ready' yet — the provider hasn't loaded
   * a portfolio to patch.
   */
  applyOptimisticCashDelta: (deltaCents: bigint) => void;
};

const AppSessionContext = createContext<AppSessionContextValue | null>(null);

/**
 * Wraps every (app)-group page. Responsibilities:
 *
 *   - Bounce unauthenticated visitors to `/`.
 *   - Run sessionStart once (drives the post-signup claim-prompt + any
 *     server-side per-session bookkeeping).
 *   - Consume a pending guest-merge token if the previous guest
 *     session left one in localStorage.
 *   - Identify into PostHog so anonymous web events fold under the
 *     canonical user id.
 *   - Hold `me` + `portfolio` in context so the sidebar/top bars can
 *     render avatar + username without each refetching, and the
 *     portfolio page can read holdings without a duplicate roundtrip.
 *
 * Rendering: while `me`/`portfolio` are loading, the shell still
 * renders so non-portfolio pages (markets, leaderboards, etc.) don't
 * block on data they don't even use. Pages that depend on session
 * state read from `useAppSession()` and render their own skeletons.
 */
export function AppSessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const api = useAuthedApi();
  const posthog = usePostHog();
  const { isLoaded, isSignedIn } = useAuth();

  const [state, setState] = useState<AppSessionState>({ kind: 'auth-loading' });
  const [showClaimPrompt, setShowClaimPrompt] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [me, portfolio] = await Promise.all([api.me(), api.portfolio()]);
      setState({ kind: 'ready', user: me.user, portfolio });
    } catch (err) {
      console.warn('[stockwars] AppSessionProvider.reload failed', err);
    }
  }, [api]);

  const applyOptimisticCashDelta = useCallback((deltaCents: bigint) => {
    setState((prev) => {
      if (prev.kind !== 'ready') return prev;
      const cashCents = BigInt(prev.portfolio.cashBalanceCents) + deltaCents;
      const holdingsCents = BigInt(prev.portfolio.holdingsValueCents);
      return {
        ...prev,
        portfolio: {
          ...prev.portfolio,
          cashBalanceCents: cashCents.toString(),
          netWorthCents: (cashCents + holdingsCents).toString(),
        },
      };
    });
  }, []);

  useEffect(() => {
    if (!isLoaded) {
      setState({ kind: 'auth-loading' });
      return;
    }
    if (!isSignedIn) {
      setState({ kind: 'unauthed' });
      router.replace('/');
      return;
    }

    let cancelled = false;
    setState({ kind: 'loading', user: null, portfolio: null });

    (async () => {
      try {
        const session = await callWithAuthRetry(() => api.sessionStart());
        if (cancelled) return;

        const mergeToken = takePendingGuestMergeToken();
        if (mergeToken) {
          try {
            await api.consumeGuestMerge(mergeToken);
          } catch (err) {
            // Non-fatal: the user can still use the app and their
            // orphan data is recoverable via /api/admin/merge-accounts.
            console.warn('[stockwars] consumeGuestMerge failed', err);
          }
          if (cancelled) return;
        }

        const [me, portfolio] = await Promise.all([
          callWithAuthRetry(() => api.me()),
          callWithAuthRetry(() => api.portfolio()),
        ]);
        if (cancelled) return;

        setState({ kind: 'ready', user: me.user, portfolio });

        // Drop the active identity into the local "known accounts"
        // registry so the /switch-account page can offer it as a
        // quick-pick on subsequent visits. Guests (no claimed email)
        // are skipped — a guest line in the picker is meaningless
        // since guest accounts can't be signed back into.
        if (me.user.accountClaimedAt !== null) {
          rememberAccount({
            userId: me.user.id,
            username: me.user.username,
            email: me.user.email,
            profileImageUrl: me.user.profileImageUrl,
          });
        }

        posthog?.identify(me.user.id, {
          username: me.user.username,
          is_guest: me.user.accountClaimedAt === null,
        });

        if (session.shouldShowClaimPrompt) setShowClaimPrompt(true);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof ApiError && err.status === 401
            ? 'You need to sign in to view this page.'
            : 'Could not load your account.';
        setState({ kind: 'error', message });
        console.error(err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn, posthog, router]);

  const value = useMemo<AppSessionContextValue>(
    () => ({ state, reload, applyOptimisticCashDelta }),
    [state, reload, applyOptimisticCashDelta],
  );

  // Auth-loading is a brief flash that we hide entirely. Unauthed
  // mounts the redirect effect above; we render nothing while it
  // navigates so no shell chrome flashes for a logged-out visitor.
  if (state.kind === 'auth-loading' || state.kind === 'unauthed') {
    return null;
  }

  return (
    <AppSessionContext.Provider value={value}>
      {children}
      {state.kind === 'ready' ? (
        <ClaimPromptModal
          open={showClaimPrompt}
          onClose={() => setShowClaimPrompt(false)}
          balanceCents={state.portfolio.cashBalanceCents}
          username={state.user.username}
        />
      ) : null}
    </AppSessionContext.Provider>
  );
}

export function useAppSession(): AppSessionContextValue {
  const ctx = useContext(AppSessionContext);
  if (!ctx) {
    throw new Error('useAppSession must be used inside <AppSessionProvider />');
  }
  return ctx;
}
