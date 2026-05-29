'use client';

import type { BadgeEarnSource, PrestigeTier } from '@stockwars/api-client';
import type { FC, ReactNode } from 'react';
import { TIER_ACCENTS, TIER_LABELS } from './icons';

/**
 * Phase 7 follow-on: tooltip body for a single prestige tier.
 *
 * This component returns ONLY the inner content of the tooltip —
 * the consumer wraps it in their existing `<Tooltip>` primitive
 * (or a simple `<div role="tooltip">`). Keeping this concern split
 * means callers can mount the tooltip in whatever scrolling /
 * positioning context fits the surrounding UI.
 *
 * Three lines:
 *   1. Tier name in tier accent color (Bronze / Silver / etc.)
 *   2. "Earned [DATE] via [PATH]" — or, for unowned tiers, "How to earn"
 *   3. Mythic-specific footnote: "Lose this if surpassed."
 */

export type BadgeTooltipProps = {
  tier: PrestigeTier;
  earnedAt?: string | null;
  earnedVia?: BadgeEarnSource | null;
  /** When set, render a "how to earn" line instead of the earned-on
   *  line. Used by `<PrestigeShowcase />` for locked tiers. */
  howToEarn?: string | null;
};

const EARN_VIA_PHRASES: Record<BadgeEarnSource, string> = {
  PAID: 'via the paid path',
  GRIND: 'via the grind path',
  HYBRID: 'on both paths at once',
};

function formatEarnedAt(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const BadgeTooltip: FC<BadgeTooltipProps> = ({ tier, earnedAt, earnedVia, howToEarn }) => {
  return (
    <div className="space-y-1 text-left">
      <div className="font-display text-sm font-semibold" style={{ color: TIER_ACCENTS[tier] }}>
        {TIER_LABELS[tier]}
      </div>
      {earnedAt && earnedVia ? (
        <div className="text-xs text-brand-textSecondary">
          Earned {formatEarnedAt(earnedAt)} {EARN_VIA_PHRASES[earnedVia]}.
        </div>
      ) : howToEarn ? (
        <div className="text-xs text-brand-textSecondary">{howToEarn}</div>
      ) : null}
      {tier === 'MYTHIC' && earnedAt ? (
        <div className="text-xs text-brand-down">Lose this if anyone passes you.</div>
      ) : null}
    </div>
  );
};

/**
 * Tiny convenience: wrap any node in a hover-only popover that
 * shows a `BadgeTooltip`. The surrounding app doesn't have a
 * shared Tooltip primitive yet (only `tooltip.tsx` from shadcn,
 * which uses Radix and pulls in extra setup), so the showcase
 * uses this lightweight `title=`-as-fallback pattern + a custom
 * floating div on hover via CSS group-hover. Good enough for v1
 * — promote to Radix once a second consumer needs it.
 */
export const BadgeWithTooltip: FC<BadgeTooltipProps & { children: ReactNode }> = ({
  children,
  ...tooltipProps
}) => {
  return (
    <span className="group relative inline-flex">
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-border bg-brand-surfaceElev px-3 py-2 shadow-lg group-hover:block group-focus-within:block"
      >
        <BadgeTooltip {...tooltipProps} />
      </span>
    </span>
  );
};
