'use client';

import { ClaimPromptModal } from '@/components/claim-prompt-modal';
import { InfoTooltip } from '@/components/info-tooltip';
import { SiteHeader } from '@/components/site-header';
import { StreakCard } from '@/components/streak-card';
import { Button } from '@/components/ui/button';
import { takePendingGuestMergeToken } from '@/lib/pending-guest-merge';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import {
  ApiError,
  type MeResponse,
  type PortfolioResponse,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; me: MeResponse['user']; portfolio: PortfolioResponse }
  | { kind: 'error'; message: string };

/**
 * Bounded retry on the two transient failures that surface during
 * a post-signup load:
 *
 *   - 401 unauthenticated: Clerk redirects to `/app` faster than its
 *     JWT propagates to the API's verifier; the first authed fetch
 *     can race the JWT.
 *   - 500 provisioning_failed: Clerk's management API can return 404
 *     for the just-created user for a beat (the JWT is valid, but
 *     `users.getUser(<id>)` is briefly inconsistent), and the auth
 *     middleware translates that miss to a 500.
 *
 * Both eventually-consistent races resolve in well under a second, so
 * a short backoff (200ms / 400ms / 800ms, ~1.4s total cap) catches
 * them while still surfacing genuine failures quickly.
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
  // Unreachable — the loop either returns or throws inside.
  throw new Error('callWithAuthRetry exhausted');
}

export function AppShell() {
  // Wait for Clerk's auth context to load and a session to be present before
  // touching the API — otherwise getToken() returns null and the request
  // hits the auth middleware unauthenticated.
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [showPrompt, setShowPrompt] = useState(false);

  // Re-fetch the user + portfolio without re-running the
  // session-start side effects (claim-prompt, auto-merge token
  // consumption). Wired into `<StreakCard onClaimed />` so cash +
  // net-worth tiles refresh after a daily-bonus claim — without
  // this, the streak card showed +$100 in its own balance row but
  // the parent's "$10,000 net worth" tile sat stale.
  const reloadAccount = useCallback(async () => {
    try {
      const [me, portfolio] = await Promise.all([api.me(), api.portfolio()]);
      setState({ kind: 'ready', me: me.user, portfolio });
    } catch (err) {
      // Stale data is the right failure mode here — refusing to
      // render the page on a single failed reload would punish the
      // user for a network hiccup. Log + leave the previous state.
      console.warn('[stockwars] reloadAccount failed', err);
    }
  }, [api]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }

    let cancelled = false;
    async function load() {
      try {
        // First authed call after a fresh Clerk signup can race the
        // server-side JWT propagation by a few hundred ms. Without a
        // retry the user lands on "Could not load account" right
        // after clicking the redirect — refreshing fixes it but
        // that's a terrible first impression. A short bounded retry
        // (max ~1.5s total) catches the race and still surfaces
        // real failures quickly.
        const session = await callWithAuthRetry(() => api.sessionStart());
        if (cancelled) return;

        // Post-signup auto-merge: if the previous guest session left a
        // signed merge token in localStorage, hand it back to the
        // server so the orphaned guest's stocks + holdings + balance
        // get credited to this fresh account. Runs BEFORE me/portfolio
        // so those reads pick up the post-merge state. Idempotent —
        // safe to call multiple times if a render re-mounts.
        const mergeToken = takePendingGuestMergeToken();
        if (mergeToken) {
          try {
            await api.consumeGuestMerge(mergeToken);
          } catch (err) {
            // Non-fatal: the user can still use the app; their orphan
            // data is recoverable via /api/admin/merge-accounts. Log
            // loud so we notice in dev.
            console.warn('[stockwars] consumeGuestMerge failed', err);
          }
          if (cancelled) return;
        }

        const [me, portfolio] = await Promise.all([
          callWithAuthRetry(() => api.me()),
          callWithAuthRetry(() => api.portfolio()),
        ]);
        if (cancelled) return;
        setState({ kind: 'ready', me: me.user, portfolio });
        if (session.shouldShowClaimPrompt) setShowPrompt(true);
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof ApiError && err.status === 401
            ? 'You need to sign in to view this page.'
            : 'Could not load your account.';
        setState({ kind: 'error', message });
        console.error(err);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn, router]);

  if (state.kind === 'loading') {
    return (
      <main className="flex min-h-screen flex-col">
        <SiteHeader />
        <div className="container py-16 text-brand-textSecondary">Loading your portfolio…</div>
      </main>
    );
  }
  if (state.kind === 'error') {
    return (
      <main className="flex min-h-screen flex-col">
        <SiteHeader />
        <div className="container py-16">
          <p className="text-brand-down">{state.message}</p>
        </div>
      </main>
    );
  }

  const { me, portfolio } = state;
  return (
    <main className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="container py-12">
        <div className="mb-8">
          <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Welcome back
          </p>
          <h1 className="font-display text-4xl font-bold text-brand-textPrimary">{me.username}</h1>
        </div>

        <div className="mb-6 grid gap-6 md:grid-cols-3">
          <div className="rounded-2xl border border-border bg-brand-surface p-6">
            <div className="mb-1 flex items-center gap-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              <span>Net worth</span>
              <InfoTooltip content="Your cash plus what your holdings would be worth if you sold them right now." />
            </div>
            <div className="font-mono text-3xl font-bold text-brand-lime">
              {formatDollars(portfolio.netWorthCents)}
            </div>
            <div className="mt-2 font-mono text-xs text-brand-textSecondary">
              cash {formatDollars(portfolio.cashBalanceCents)} · holdings{' '}
              {formatDollars(portfolio.holdingsValueCents)}
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-brand-surface p-6">
            <div className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              Quick actions
            </div>
            <Link href="/stocks">
              <Button variant="outline" className="w-full font-display">
                Browse stocks
              </Button>
            </Link>
            <Link href="/stocks/create">
              <Button className="w-full font-display">Create a stock</Button>
            </Link>
          </div>
          <StreakCard
            initialStreakDays={me.streakDays}
            initialBalanceCents={portfolio.cashBalanceCents}
            initialLastClaimAt={me.lastDailyClaimAt}
            onClaimed={() => {
              void reloadAccount();
            }}
          />
        </div>

        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg text-brand-textPrimary">Your holdings</h2>
            <span className="font-mono text-xs text-brand-textSecondary">
              {portfolio.holdings.length} position{portfolio.holdings.length === 1 ? '' : 's'}
            </span>
          </div>
          {portfolio.holdings.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-6 text-center text-sm text-brand-textSecondary">
              You don&apos;t hold any stocks yet.{' '}
              <Link href="/stocks" className="text-brand-lime underline">
                Find one to buy
              </Link>{' '}
              or{' '}
              <Link href="/stocks/create" className="text-brand-lime underline">
                launch your own
              </Link>
              .
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {portfolio.holdings.map((h) => {
                const unrealized = BigInt(h.unrealizedCents);
                const positive = unrealized >= 0n;
                return (
                  <li key={h.holding.id} className="flex items-center justify-between py-3">
                    <div className="flex flex-col">
                      <Link href={`/s/${h.stock.ticker}`}>
                        <span className="font-display text-base text-brand-textPrimary">
                          {h.stock.displayName}
                        </span>
                      </Link>
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-brand-textSecondary">
                        ${h.stock.ticker} · {h.holding.shares} sh · avg{' '}
                        {formatPrice(h.holding.avgCostCentiCents)}
                        <InfoTooltip content="The average price you paid per share you still hold." />
                      </span>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm text-brand-textPrimary">
                        {formatDollars(h.marketValueCents)}
                      </div>
                      <div
                        className={`inline-flex items-center justify-end gap-1 font-mono text-xs ${positive ? 'text-brand-up' : 'text-brand-down'}`}
                      >
                        <span>
                          {positive ? '+' : ''}
                          {formatDollars(h.unrealizedCents)}
                        </span>
                        <InfoTooltip content="Profit or loss on this position right now, based on what you could sell for." />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="mt-6 rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Account
          </div>
          <div className="mb-4 font-body text-sm text-brand-textPrimary">
            {me.accountClaimedAt
              ? 'Signed up'
              : 'Guest — sign up from settings to save your progress.'}
          </div>
          <div className="inline-flex items-center gap-1 font-mono text-xs text-brand-textSecondary">
            <span>
              Referral code <span className="text-brand-textPrimary">{me.referralCode}</span>
            </span>
            <InfoTooltip content="Share this code with a friend. You both get $5,000 when they make their first trade." />
          </div>
          <div className="mt-2">
            <Link href="/refer" className="font-mono text-xs text-brand-lime hover:underline">
              Share your link →
            </Link>
          </div>
        </div>
      </div>
      <ClaimPromptModal
        open={showPrompt}
        onClose={() => setShowPrompt(false)}
        balanceCents={portfolio.cashBalanceCents}
        username={me.username}
      />
    </main>
  );
}
