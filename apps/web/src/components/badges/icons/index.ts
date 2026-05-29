import type { PrestigeTier } from '@stockwars/api-client';
import type { FC } from 'react';
import { BronzeBadge } from './BronzeBadge';
import { GoldBadge } from './GoldBadge';
import { MythicBadge } from './MythicBadge';
import { PlatinumBadge } from './PlatinumBadge';
import { SilverBadge } from './SilverBadge';
import type { BadgeIconProps } from './types';

/**
 * Tier → icon component lookup. Centralizes the mapping so the
 * `<PrestigeBadge />` wrapper doesn't switch on tier itself.
 */
export const BADGE_ICONS: Record<PrestigeTier, FC<BadgeIconProps>> = {
  BRONZE: BronzeBadge,
  SILVER: SilverBadge,
  GOLD: GoldBadge,
  PLATINUM: PlatinumBadge,
  MYTHIC: MythicBadge,
};

export const TIER_LABELS: Record<PrestigeTier, string> = {
  BRONZE: 'Bronze',
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
  MYTHIC: 'Mythic',
};

/**
 * Tier accent colors — pulled out for tooltip headers and any UI
 * that wants to mirror the badge's face color in surrounding chrome.
 * Picks the most-recognizable single hex from each tier's gradient.
 */
export const TIER_ACCENTS: Record<PrestigeTier, string> = {
  BRONZE: '#CD7F32',
  SILVER: '#D8DCE3',
  GOLD: '#FCD34D',
  PLATINUM: '#7DD3FC',
  MYTHIC: '#C4FF00',
};

export type { BadgeIconProps };
export { BronzeBadge, GoldBadge, MythicBadge, PlatinumBadge, SilverBadge };
