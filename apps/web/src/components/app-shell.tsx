'use client';

import { ClaimPromptModal } from '@/components/claim-prompt-modal';
import { StreakCard } from '@/components/streak-card';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, type MeResponse } from '@stockwars/api-client';
import { useEffect, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; me: MeResponse['user'] }
  | { kind: 'error'; message: string };

export function AppShell() {
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        // sessionStart first → returns the prompt decision and stamps lastSessionAt.
        const session = await api.sessionStart();
        if (cancelled) return;
        const me = await api.me();
        if (cancelled) return;
        setState({ kind: 'ready', me: me.user });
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
  }, [api]);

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
