'use client';

import { ClaimPromptModal } from '@/components/claim-prompt-modal';
import { StreakCard } from '@/components/streak-card';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import { ApiError, type MeResponse } from '@stockwars/api-client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; me: MeResponse['user'] }
  | { kind: 'error'; message: string };

const PROVISION_RETRIES = 6;
const PROVISION_BACKOFF_MS = 500;

export function AppShell() {
  // Wait for Clerk's auth context to load and a session to be present before
  // touching the API — otherwise getToken() returns null and the request
  // hits the auth middleware unauthenticated.
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }

    let cancelled = false;
    async function load() {
      // The user.created webhook may not have landed yet — retry a few times
      // on `user_not_provisioned` so a slow tunnel doesn't show a hard error.
      for (let attempt = 0; attempt < PROVISION_RETRIES; attempt++) {
        try {
          const session = await api.sessionStart();
          if (cancelled) return;
          const me = await api.me();
          if (cancelled) return;
          setState({ kind: 'ready', me: me.user });
          if (session.shouldShowClaimPrompt) setShowPrompt(true);
          return;
        } catch (err) {
          if (cancelled) return;
          const isProvisioning =
            err instanceof ApiError &&
            err.status === 401 &&
            (err.body as { error?: string } | null)?.error === 'user_not_provisioned';
          if (isProvisioning && attempt < PROVISION_RETRIES - 1) {
            await new Promise((r) => setTimeout(r, PROVISION_BACKOFF_MS));
            continue;
          }
          const message =
            err instanceof ApiError && err.status === 401
              ? 'You need to sign in to view this page.'
              : 'Could not load your account.';
          setState({ kind: 'error', message });
          console.error(err);
          return;
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn, router]);

  if (state.kind === 'loading') {
    return <div className="container py-16 text-brand-textSecondary">Loading your portfolio…</div>;
  }
  if (state.kind === 'error') {
    return (
      <div className="container py-16">
        <p className="text-brand-down">{state.message}</p>
      </div>
    );
  }

  const { me } = state;
  return (
    <>
      <main className="container py-12">
        <div className="mb-8">
          <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Welcome back
          </p>
          <h1 className="font-display text-4xl font-bold text-brand-textPrimary">{me.username}</h1>
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <StreakCard
            initialStreakDays={me.streakDays}
            initialBalanceCents={me.cashBalance}
            initialLastClaimAt={me.lastDailyClaimAt}
          />
          <div className="rounded-2xl border border-border bg-brand-surface p-6">
            <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              Account
            </div>
            <div className="mb-4 font-body text-sm text-brand-textPrimary">
              {me.accountClaimedAt
                ? 'Claimed account'
                : 'Guest — claim it from settings to keep it forever.'}
            </div>
            <div className="font-mono text-xs text-brand-textSecondary">
              Referral code <span className="text-brand-textPrimary">{me.referralCode}</span>
            </div>
          </div>
        </div>
      </main>
      <ClaimPromptModal
        open={showPrompt}
        onClose={() => setShowPrompt(false)}
        balanceCents={me.cashBalance}
        username={me.username}
      />
    </>
  );
}
