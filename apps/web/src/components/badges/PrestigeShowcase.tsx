'use client';

import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import type { PrestigeTier, TierProgressResponse } from '@stockwars/api-client';
import { type FC, useEffect, useState } from 'react';
import { BadgeWithTooltip } from './BadgeTooltip';
import { PrestigeBadge } from './PrestigeBadge';
import { TierRequirementsModal } from './TierRequirementsModal';
import { TIER_ACCENTS, TIER_LABELS } from './icons';

/**
 * Phase 7 follow-on (May 2026 hardening): prestige badge showcase.
 *
 * Each tier card surfaces a single primary action depending on
 * ownership:
 *   - Earned + not equipped → Equip button.
 *   - Earned + equipped     → "Equipped" pill.
 *   - Locked                → progress bar against the required
 *                             net-worth floor + "Requirements" link.
 *
 * The full earn criteria (Required + the "one of the following"
 * list) lives in <TierRequirementsModal /> — every card has a
 * "Requirements" button that opens it. Owners see it as a recap
 * of what they accomplished, climbers see it as the spec.
 */

export type PrestigeShowcaseProps = {
  className?: string;
};

type Tier = TierProgressResponse['tiers'][number];

export const PrestigeShowcase: FC<PrestigeShowcaseProps> = ({ className }) => {
  const api = useAuthedApi();
  const [data, setData] = useState<TierProgressResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Optimistic equip state: server is the source of truth, but we
  // flip the pill instantly so the user gets feedback before the
  // PATCH round-trips. Reverted on error.
  const [pending, setPending] = useState<PrestigeTier | null | undefined>(undefined);
  const [reqOpen, setReqOpen] = useState<Tier | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getMyBadgeProgress()
      .then((res) => {
        if (cancelled) return;
        setData(res);
      })
      .catch(() => {
        if (cancelled) return;
        setErr("Couldn't load badge progress.");
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (err) {
    return (
      <section className={cn('rounded-2xl border border-border bg-brand-surface p-6', className)}>
        <h2 className="font-display text-lg text-brand-textPrimary">Prestige badges</h2>
        <p className="mt-2 text-sm text-brand-down">{err}</p>
      </section>
    );
  }
  if (!data) {
    return (
      <section className={cn('rounded-2xl border border-border bg-brand-surface p-6', className)}>
        <h2 className="font-display text-lg text-brand-textPrimary">Prestige badges</h2>
        <OrbitLoaderInline className="mt-2" />
      </section>
    );
  }

  const earnedCount = data.tiers.filter((t) => t.owned).length;
  const equipped = pending !== undefined ? pending : data.equippedBadge;

  async function handleEquip(tier: PrestigeTier | null) {
    const prev = data?.equippedBadge ?? null;
    setPending(tier);
    try {
      await api.setEquippedBadge(tier);
      const fresh = await api.getMyBadgeProgress();
      setData(fresh);
      setPending(undefined);
    } catch {
      setPending(prev);
      setErr("Couldn't update equipped badge.");
    }
  }

  return (
    <>
      <section className={cn('rounded-2xl border border-border bg-brand-surface p-6', className)}>
        <div className="flex items-end justify-between">
          <div>
            <h2 className="font-display text-lg text-brand-textPrimary">Prestige badges</h2>
            <p className="mt-1 text-xs text-brand-textSecondary">
              Pick one to display next to your username everywhere.
            </p>
          </div>
          <div className="font-mono text-xs text-brand-textSecondary">
            {earnedCount} / {data.tiers.length} earned
          </div>
        </div>
        {equipped ? (
          <button
            type="button"
            onClick={() => handleEquip(null)}
            className="mt-3 rounded-full border border-border bg-brand-midnight px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
          >
            Unequip {TIER_LABELS[equipped]}
          </button>
        ) : null}
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.tiers.map((tier) => {
            const accent = TIER_ACCENTS[tier.tier];
            const label = TIER_LABELS[tier.tier];
            const isEquipped = tier.owned && equipped === tier.tier;
            return (
              <div
                key={tier.tier}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-xl border p-4 text-center transition-colors',
                  tier.owned
                    ? isEquipped
                      ? 'border-brand-lime bg-brand-midnight'
                      : 'border-border bg-brand-midnight'
                    : 'border-border bg-brand-midnight',
                )}
                style={isEquipped ? { boxShadow: `0 0 0 1px ${accent}40` } : undefined}
              >
                {tier.owned ? (
                  <BadgeWithTooltip
                    tier={tier.tier}
                    earnedAt={tier.earnedAt}
                    earnedVia={tier.earnedVia}
                  >
                    <PrestigeBadge tier={tier.tier} size="large" />
                  </BadgeWithTooltip>
                ) : (
                  <span className="opacity-30 grayscale">
                    <PrestigeBadge tier={tier.tier} size="large" />
                  </span>
                )}
                <div
                  className="font-display text-sm"
                  style={{ color: tier.owned ? accent : undefined }}
                >
                  {label}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  {tier.owned ? (isEquipped ? 'Equipped' : 'Earned') : 'Locked'}
                </div>
                {/* Locked tiers show the progress against the hard
                    floor (net worth). Earned tiers skip the bar —
                    the criteria already lit up green. */}
                {!tier.owned ? <RequiredProgress required={tier.required} accent={accent} /> : null}

                <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                  {tier.owned && !isEquipped ? (
                    <button
                      type="button"
                      onClick={() => handleEquip(tier.tier)}
                      className="rounded-full border border-border px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-textPrimary hover:border-brand-lime hover:text-brand-lime"
                    >
                      Equip
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setReqOpen(tier)}
                    className="rounded-full border border-border px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:border-brand-lime hover:text-brand-lime"
                  >
                    Requirements
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <TierRequirementsModal
        open={reqOpen !== null}
        tierProgress={reqOpen}
        onClose={() => setReqOpen(null)}
      />
    </>
  );
};

const RequiredProgress: FC<{
  required: Tier['required'];
  accent: string;
}> = ({ required, accent }) => {
  const pct = Math.min(100, Math.max(0, required.progress));
  return (
    <div className="w-full">
      <div className="flex items-baseline justify-between gap-2 font-mono text-[10px]">
        <span className={required.met ? 'text-brand-up' : 'text-brand-textPrimary'}>
          {required.current || required.label}
        </span>
        {required.target ? (
          <span className="text-brand-textSecondary">/ {required.target}</span>
        ) : null}
      </div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-brand-surfaceElev">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, backgroundColor: required.met ? '#34D399' : accent }}
        />
      </div>
    </div>
  );
};
