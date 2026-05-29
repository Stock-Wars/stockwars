'use client';

import { cn } from '@/lib/utils';
import type { BadgeEarnSource, PrestigeTier } from '@stockwars/api-client';
import { motion } from 'framer-motion';
import type { FC } from 'react';
import { BADGE_ICONS, TIER_ACCENTS, TIER_LABELS } from './icons';

/**
 * Phase 7 follow-on: the canonical wrapper for a single prestige
 * badge. All callers (EquippedBadge, PrestigeShowcase, tooltips,
 * etc.) go through this — keeps motion + sizing + label conventions
 * in one place.
 *
 * Sizes:
 *   - inline : 12px — sits in body text next to a username
 *   - small  : 16px — leaderboard rows, comments, holders list
 *   - medium : 24px — leaderboard podium
 *   - large  : 32px — settings showcase, tooltip header, gallery card
 *   - xlarge : 48px — stock detail creator, public profile body
 *   - huge   : 64px — profile-header equipped badge (own + public)
 *
 * Motion: only Mythic gets a slow 360° rotation (8s linear loop).
 * That motion exclusivity is a brand lock — it reinforces Mythic's
 * "current crown" status without competing animations on the lower
 * tiers. The lower tiers stay completely static.
 */

export type PrestigeBadgeProps = {
  tier: PrestigeTier;
  size?: 'inline' | 'small' | 'medium' | 'large' | 'xlarge' | 'huge';
  showLabel?: boolean;
  /** Used when pairing the badge with a tooltip — the wrapper itself
   *  doesn't render a tooltip, but it accepts the prop for parity
   *  with caller conventions. */
  earnedVia?: BadgeEarnSource;
  className?: string;
};

const SIZE_MAP: Record<NonNullable<PrestigeBadgeProps['size']>, number> = {
  inline: 12,
  small: 16,
  medium: 24,
  large: 32,
  xlarge: 48,
  huge: 64,
};

export const PrestigeBadge: FC<PrestigeBadgeProps> = ({
  tier,
  size = 'small',
  showLabel,
  className,
}) => {
  const Icon = BADGE_ICONS[tier];
  const px = SIZE_MAP[size];
  const isMythic = tier === 'MYTHIC';

  // Slow 360° rotation, 8s loop, infinite. Linear easing keeps the
  // spin subtle — easeInOut would feel sing-songy at this speed.
  // Only applied to Mythic; other tiers render the bare icon.
  const iconNode = isMythic ? (
    <motion.span
      // Inline-flex container so the rotation pivots the badge's
      // visual center, not the leading text baseline.
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: px, height: px }}
      animate={{ rotate: 360 }}
      transition={{ duration: 8, repeat: Number.POSITIVE_INFINITY, ease: 'linear' }}
    >
      <Icon size={px} />
    </motion.span>
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: px, height: px }}
    >
      <Icon size={px} />
    </span>
  );

  if (!showLabel) {
    return (
      <span className={cn('inline-flex items-center align-middle', className)}>{iconNode}</span>
    );
  }

  // Label typography scales with the icon — keeps the tier name
  // readable next to the bigger sizes without overwhelming the badge.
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
      style={{ color: TIER_ACCENTS[tier] }}
    >
      {iconNode}
      <span className="font-display font-semibold">{TIER_LABELS[tier]}</span>
    </span>
  );
};
