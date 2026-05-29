'use client';

import { cn } from '@/lib/utils';
import type { PrestigeTier } from '@stockwars/api-client';
import type { FC } from 'react';
import { PrestigeBadge } from './PrestigeBadge';
import { TIER_ACCENTS, TIER_LABELS } from './icons';

/**
 * Phase 7 follow-on: renders the SINGLE badge a user has equipped (or
 * the server-derived fallback in `effectiveBadge`). This is the
 * canonical surface used next to a username on every cross-user view —
 * comments, leaderboards, holders list, stock detail header.
 *
 * Why one-badge instead of <UserBadgeRow />:
 *   - The user explicitly picks ONE badge to advertise. Showing all
 *     of them everywhere flattens the prestige hierarchy and steals
 *     surface area from the username itself.
 *   - The server already derived `effectiveBadge` (equipped if owned,
 *     else highest live tier). Consumers just render it — no client
 *     branching.
 *
 * Sizing: thin shim over PrestigeBadge — every size token maps 1:1
 * to a PrestigeBadge size. Profile headers use `huge` (64px) so the
 * equipped tier feels like a status symbol next to the username, not
 * a footnote. Cross-user surfaces use `small` / `medium`.
 */

export type EquippedBadgeProps = {
  /** The server-derived `effectiveBadge` for the user. Render nothing
   *  when null (the user has no live tiers). */
  tier: PrestigeTier | null;
  size?: 'small' | 'medium' | 'large' | 'xlarge' | 'huge';
  /** When true, render the tier name next to the icon. Used on the
   *  user's own profile header where space allows. */
  showLabel?: boolean;
  className?: string;
};

export const EquippedBadge: FC<EquippedBadgeProps> = ({
  tier,
  size = 'small',
  showLabel,
  className,
}) => {
  if (!tier) return null;
  const label = TIER_LABELS[tier];
  const accent = TIER_ACCENTS[tier];

  if (!showLabel) {
    return <PrestigeBadge tier={tier} size={size} className={cn('align-middle', className)} />;
  }

  // Label scales alongside the icon so "Mythic" doesn't look stranded
  // next to a 64px badge.
  const labelClass =
    size === 'huge'
      ? 'text-lg'
      : size === 'xlarge'
        ? 'text-base'
        : size === 'large'
          ? 'text-sm'
          : 'text-xs';

  return (
    <span
      className={cn('inline-flex items-center gap-1.5 align-middle', labelClass, className)}
      style={{ color: accent }}
    >
      <PrestigeBadge tier={tier} size={size} />
      <span className="font-display font-semibold">{label}</span>
    </span>
  );
};
