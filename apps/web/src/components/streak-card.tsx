'use client';

import { InfoTooltip } from '@/components/info-tooltip';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, formatDollars } from '@stockwars/api-client';
import { useState } from 'react';

type StreakCardProps = {
  initialStreakDays: number;
  initialBalanceCents: string;
  initialLastClaimAt: string | null;
  /**
   * Fired after a successful claim. The card updates its own balance
   * + streak optimistically, but every other surface (net worth tile,
   * portfolio holdings) lives in the parent — without this callback
   * the parent's cash + net-worth values stay one daily-bonus stale.
   */
  onClaimed?: () => void;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function nextClaimAtFrom(lastClaimAt: string | null): Date | null {
  if (!lastClaimAt) return null;
  return new Date(new Date(lastClaimAt).getTime() + DAY_MS);
}

export function StreakCard({
  initialStreakDays,
  initialBalanceCents,
  initialLastClaimAt,
  onClaimed,
}: StreakCardProps) {
  const api = useAuthedApi();
  const [streak, setStreak] = useState(initialStreakDays);
  const [balance, setBalance] = useState(initialBalanceCents);
  const [nextClaimAt, setNextClaimAt] = useState<Date | null>(nextClaimAtFrom(initialLastClaimAt));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cooldownActive = nextClaimAt ? nextClaimAt.getTime() > Date.now() : false;

  async function claim() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.claimStreak();
      setStreak(result.streakDays);
      setBalance(result.balanceCents);
      setNextClaimAt(new Date(result.nextClaimAt));
      onClaimed?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Already claimed today — come back tomorrow.');
      } else {
        setError('Could not claim your bonus. Try again.');
        console.error(err);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-6">
      <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        Balance
      </div>
      {/* Compact at $1K so even a starter $7.5K balance fits the
          tile width — text-4xl mono digits run out of room
          surprisingly fast. Sub-$1K still renders the full
          $850.00 form so beginners aren't stuck reading "$0.0K". */}
      <div className="mb-6 truncate font-mono text-4xl font-bold text-brand-lime">
        {formatDollars(balance, { compact: true, compactThreshold: 1_000 })}
      </div>
      <div className="mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        <span>Daily streak</span>
        <InfoTooltip content="Claim every day to grow your streak. Bigger streaks = bigger rewards." />
        <span className="ml-auto text-brand-textPrimary">Day {streak}</span>
      </div>
      <div className="mb-4 flex gap-1">
        {(['d1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7'] as const).map((slot, i) => (
          <div
            key={slot}
            className={`h-2 flex-1 rounded-full ${
              i < streak ? 'bg-brand-lime' : 'bg-brand-surfaceElev'
            }`}
          />
        ))}
      </div>
      <Button
        onClick={claim}
        disabled={busy || cooldownActive}
        // text-sm on the post-claim copy so "Come back tomorrow"
        // doesn't overflow the tile button on narrower viewports.
        // The pre-claim CTA stays at the default size — it's the
        // primary action and deserves the prominence.
        className={`w-full font-display ${cooldownActive ? 'text-sm' : ''}`}
      >
        {cooldownActive ? 'Come back tomorrow' : busy ? 'Claiming…' : "Claim today's bonus"}
      </Button>
      {error ? <p className="mt-2 text-xs text-brand-down">{error}</p> : null}
    </div>
  );
}
