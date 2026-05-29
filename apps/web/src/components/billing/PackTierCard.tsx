'use client';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDollars } from '@stockwars/api-client';
import { CURRENCY_PACK_REWARDS, type CurrencyPackTier } from '@stockwars/config';
import type { FC } from 'react';

/**
 * Phase 7: single pack card for the seven-tier currency-pack grid.
 *
 * `disabledReason` lets the parent gray out the card with a reason
 * (cap exceeded, not enough headroom, etc.) without unmounting the
 * card — keeps the layout stable and the price visible so the user
 * sees what they're missing.
 *
 * Pricing display: `originalPriceCents` is shown struck-through
 * above the live `priceCents` whenever it's strictly higher (anchor
 * pricing). The savings % chip in the header doubles down — you see
 * the discount in two places without the layout becoming a noisy
 * coupon site.
 *
 * The Bronze-badge unlock is NOT repeated per card — it's a banner
 * above the grid (every paid pack unlocks it; saying it seven times
 * was noise). The card focuses on price + cash + bonus.
 */

export type PackTierCardProps = {
  tier: CurrencyPackTier;
  highlighted?: boolean;
  pending?: boolean;
  disabledReason?: string | null;
  onBuy: (tier: CurrencyPackTier) => void;
};

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export const PackTierCard: FC<PackTierCardProps> = ({
  tier,
  highlighted,
  pending,
  disabledReason,
  onBuy,
}) => {
  const reward = CURRENCY_PACK_REWARDS[tier];
  const disabled = Boolean(disabledReason) || pending;
  const hasDiscount = reward.originalPriceCents > reward.priceCents;
  const savingsPct = hasDiscount
    ? Math.round(
        ((reward.originalPriceCents - reward.priceCents) / reward.originalPriceCents) * 100,
      )
    : 0;
  return (
    <div
      className={cn(
        'flex flex-col rounded-2xl border bg-brand-surface p-5',
        highlighted ? 'border-brand-lime' : 'border-border',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-display text-lg text-brand-textPrimary">{reward.label}</div>
        <div className="flex flex-col items-end gap-1">
          {reward.bonusPct > 0 ? (
            <span className="rounded-full border border-brand-lime/30 bg-brand-lime/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
              +{reward.bonusPct}% cash
            </span>
          ) : null}
          {hasDiscount ? (
            <span className="rounded-full border border-brand-down/40 bg-brand-down/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-down">
              −{savingsPct}%
            </span>
          ) : null}
        </div>
      </div>
      <div className="mt-4 font-mono text-2xl font-bold text-brand-textPrimary">
        {formatDollars(reward.cashCents)}
      </div>
      <div className="mt-1 text-xs text-brand-textSecondary">in-game cash</div>
      <div className="mt-4 flex items-baseline gap-2">
        {hasDiscount ? (
          <span className="font-mono text-sm text-brand-textSecondary line-through">
            {formatUsd(reward.originalPriceCents)}
          </span>
        ) : null}
        <span className="font-mono text-base font-bold text-brand-lime">
          {formatUsd(reward.priceCents)}
        </span>
      </div>
      <div className="text-xs text-brand-textSecondary">USD</div>
      {/* Spacer pushes the button to the bottom so cards stay
          aligned regardless of whether the strikethrough price line
          rendered. */}
      <div className="mt-5 flex-1" />
      <div>
        <Button onClick={() => onBuy(tier)} disabled={disabled} className="w-full font-display">
          {pending ? 'Opening Stripe…' : 'Buy'}
        </Button>
        {disabledReason ? (
          <p className="mt-2 text-center text-xs text-brand-down">{disabledReason}</p>
        ) : null}
      </div>
    </div>
  );
};
