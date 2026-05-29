import { isVipBadgeId, isVipUsernameColor } from '@stockwars/config';
import type { Prisma, PrismaClient } from '@stockwars/db';
import { InvalidVipBrandingError, VipRequiredError } from '../lib/errors.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';
import { isVip } from './vip.js';

/**
 * Phase 7: cosmetic grants — currently just badge ids on the user's
 * `vipBadgeIds[]`. Lives in its own service so the webhook handler
 * doesn't reach into User columns directly; future cosmetic types
 * (frames, stock palettes, etc.) plug in here without touching the
 * webhook code paths.
 *
 * `grant` is idempotent (no-op if the user already owns the badge).
 * `revoke` removes the badge if present. Both validate the badge id
 * against the curated set — a webhook payload can't slip an
 * arbitrary string through.
 */

export async function grantCosmetic(
  userId: string,
  cosmeticId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  if (!isVipBadgeId(cosmeticId)) return;
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { vipBadgeIds: true },
  });
  if (!user) return;
  if (user.vipBadgeIds.includes(cosmeticId)) return;
  await client.user.update({
    where: { id: userId },
    data: { vipBadgeIds: { set: [...user.vipBadgeIds, cosmeticId] } },
  });
}

export async function revokeCosmetic(
  userId: string,
  cosmeticId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  if (!isVipBadgeId(cosmeticId)) return;
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { vipBadgeIds: true },
  });
  if (!user) return;
  if (!user.vipBadgeIds.includes(cosmeticId)) return;
  await client.user.update({
    where: { id: userId },
    data: { vipBadgeIds: { set: user.vipBadgeIds.filter((id) => id !== cosmeticId) } },
  });
}

export type UpdateMyCosmeticsInput = {
  userId: string;
  // Each field is `undefined` to leave it untouched, `null` to clear,
  // or a curated value to set. Display badges (vipBadgeIds) replaces
  // the array — caller passes the full set they want shown.
  vipUsernameColor?: string | null;
  vipUsernameGlow?: boolean;
  displayBadgeIds?: string[];
};

/**
 * Phase 7: VIP cosmetic write. Validates EVERY field against the
 * curated palette server-side — non-VIP users can't reach this code
 * path (403'd), and VIP users sending bogus hex/glyph values get
 * InvalidVipBrandingError instead of poisoning the row.
 *
 * Display badges: the user can pick which OWNED badges to show on
 * their profile. We intersect the requested set with their current
 * `vipBadgeIds` (= owned, set by webhook grants) so a client request
 * can't smuggle in a badge they haven't earned.
 */
export async function updateMyCosmetics(input: UpdateMyCosmeticsInput): Promise<void> {
  const userIsVip = await isVip(input.userId);
  if (!userIsVip) throw new VipRequiredError('cosmetics');

  if (
    input.vipUsernameColor !== undefined &&
    input.vipUsernameColor !== null &&
    !isVipUsernameColor(input.vipUsernameColor)
  ) {
    throw new InvalidVipBrandingError('username_color');
  }

  // Display-badge filtering: keep only badges the user actually owns.
  let displaySet: string[] | undefined = undefined;
  if (input.displayBadgeIds !== undefined) {
    const owner = await defaultPrisma.user.findUnique({
      where: { id: input.userId },
      select: { vipBadgeIds: true },
    });
    if (!owner) return;
    const owned = new Set(owner.vipBadgeIds);
    displaySet = input.displayBadgeIds.filter((id) => isVipBadgeId(id) && owned.has(id));
  }

  await defaultPrisma.user.update({
    where: { id: input.userId },
    data: {
      ...(input.vipUsernameColor !== undefined ? { vipUsernameColor: input.vipUsernameColor } : {}),
      ...(input.vipUsernameGlow !== undefined ? { vipUsernameGlow: input.vipUsernameGlow } : {}),
      ...(displaySet !== undefined ? { vipBadgeIds: { set: displaySet } } : {}),
    },
  });
}
