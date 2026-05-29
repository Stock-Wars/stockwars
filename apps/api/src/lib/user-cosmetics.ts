import type { PrestigeTier, UserBadge } from '@stockwars/db';
import { effectiveBadge } from '../services/badges.js';

/**
 * Phase 7 follow-on: shared cosmetic fields for every cross-user
 * DTO. Bundles the fields that decide how a username renders:
 *
 *   - vipUsernameColor / vipUsernameGlow → `<StyledUsername />`
 *   - vipBadgeIds                        → currency-pack cosmetic pills
 *   - prestigeBadges                     → live tier list (Mythic only
 *                                          when not revoked)
 *   - equippedBadge                      → the tier the user CHOSE to
 *                                          display (nullable)
 *   - effectiveBadge                     → server-derived: equipped if
 *                                          owned, else highest live
 *                                          tier. The single tier that
 *                                          surfaces render next to the
 *                                          username.
 *
 * `prestigeBadges` is kept on the bundle for surfaces that want the
 * full collection (the user's own showcase, public profile). Cross-
 * user surfaces only render `effectiveBadge`.
 */

export const USER_COSMETICS_SELECT = {
  vipUsernameColor: true,
  vipUsernameGlow: true,
  vipBadgeIds: true,
  profileImageUrl: true,
  equippedBadge: true,
  badges: {
    where: {
      // Mythic only counts when not revoked. Other tiers persist
      // forever once earned, so they always render.
      OR: [{ tier: { not: 'MYTHIC' as PrestigeTier } }, { revokedAt: null }],
    },
    select: { tier: true },
  },
};

export type UserCosmeticsBundle = {
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  /** VIP-uploaded avatar image URL. When set, cross-user surfaces
   *  render this in the avatar circle instead of the lime-tinted
   *  initial. Null = fall back to color tint. */
  profileImageUrl: string | null;
  prestigeBadges: PrestigeTier[];
  equippedBadge: PrestigeTier | null;
  /** Server-derived: equipped if owned, else highest live tier. The
   *  client renders this single tier next to the username. */
  effectiveBadge: PrestigeTier | null;
};

type UserWithCosmetics = {
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  profileImageUrl: string | null;
  equippedBadge: PrestigeTier | null;
  badges: Array<Pick<UserBadge, 'tier'>>;
};

export function toUserCosmetics(user: UserWithCosmetics): UserCosmeticsBundle {
  const live = user.badges.map((b) => b.tier);
  return {
    vipUsernameColor: user.vipUsernameColor,
    vipUsernameGlow: user.vipUsernameGlow,
    vipBadgeIds: user.vipBadgeIds,
    profileImageUrl: user.profileImageUrl,
    prestigeBadges: live,
    equippedBadge: user.equippedBadge,
    effectiveBadge: effectiveBadge(user.equippedBadge, live),
  };
}

/**
 * Empty cosmetic bundle for tombstone / soft-deleted user rows.
 * Every cross-user surface gets the same shape — deleted users
 * just have null / empty values, not a different DTO.
 */
export const TOMBSTONE_COSMETICS: UserCosmeticsBundle = {
  vipUsernameColor: null,
  vipUsernameGlow: false,
  vipBadgeIds: [],
  profileImageUrl: null,
  prestigeBadges: [],
  equippedBadge: null,
  effectiveBadge: null,
};
