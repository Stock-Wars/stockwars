import { cashForShares } from '@stockwars/config';
import type { BadgeEarnSource, PrestigeTier, Prisma, PrismaClient } from '@stockwars/db';
import { prisma as defaultPrisma } from '../lib/prisma.js';
import {
  type PendingNotification,
  notifyBadgeEarned,
  notifyMythicEarned,
  notifyMythicLost,
} from './notifications.js';

/**
 * Phase 7 follow-on: prestige badge service.
 *
 * Five tiers, two earn-paths each:
 *   BRONZE   — any payment | net worth ≥ 100M cents ($10k)
 *   SILVER   — active VIP    | net worth ≥ 1B cents ($100k)
 *   GOLD     — 90 days VIP   | net worth ≥ 10B cents ($1M)
 *   PLATINUM — 365 days VIP  | top 5 weekly traders (awarded by job)
 *   MYTHIC   — current #1 all-time net worth (transfers continuously)
 *
 * Bronze through Platinum persist forever once earned. Mythic is the
 * exception — only one user holds it at a time, and the recompute
 * flow transfers it as the all-time net-worth ranking changes.
 *
 * Idempotent everywhere:
 *   * `awardBadge()` catches the (userId, tier) unique violation and
 *     returns `false` silently — re-earning is a no-op.
 *   * `recomputeMythic()` short-circuits when the holder hasn't
 *     changed (no DB write).
 *   * `checkAndAwardPersistentTiers()` skips tiers the user already
 *     owns.
 */

export const NET_WORTH_THRESHOLDS: Record<'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM', bigint> = {
  BRONZE: 2_500_000n, //         $25,000
  SILVER: 10_000_000n, //       $100,000
  GOLD: 100_000_000n, //       $1,000,000
  PLATINUM: 10_000_000_000n, // $100,000,000
};

/**
 * Phase 7 follow-on (May 2026): the prestige system was hardened so
 * each tier requires BOTH a net-worth floor AND at least one earn
 * path from a list. This replaces the older "either/or" structure
 * (any-payment OR net-worth) which let users grind to Silver without
 * any in-game accomplishment behind it.
 *
 * The two-condition design:
 *   - `required`: a hard floor (currently always net worth — keeps the
 *     UI copy uniform and the math simple).
 *   - `anyOf`: a non-empty set of accomplishments. Any one is enough.
 *
 * Storage stays on `UserBadge` (one row per (userId, tier), unique).
 * `earnedVia` is the path that triggered the award; once set on first
 * award it never updates (matches awardBadge's idempotency).
 */
export type RequiredCondition = {
  kind: 'net_worth';
  thresholdCents: bigint;
  label: string;
};

export type AnyOfCondition =
  | { kind: 'any_purchase'; label: string }
  | { kind: 'active_vip'; label: string }
  | { kind: 'vip_days'; days: number; label: string }
  | { kind: 'has_listed_stock'; label: string }
  | { kind: 'whale_purchase'; label: string }
  | { kind: 'weekly_top_n'; n: number; label: string }
  | { kind: 'all_time_top_n'; n: number; label: string };

export type TierRequirement = {
  required: RequiredCondition;
  anyOf: AnyOfCondition[];
};

export const TIER_REQUIREMENTS: Record<PrestigeTier, TierRequirement> = {
  BRONZE: {
    required: {
      kind: 'net_worth',
      thresholdCents: NET_WORTH_THRESHOLDS.BRONZE,
      label: '$25,000 net worth',
    },
    anyOf: [
      { kind: 'any_purchase', label: 'Any paid purchase' },
      { kind: 'weekly_top_n', n: 25, label: 'Top 25 on the weekly traders board' },
    ],
  },
  SILVER: {
    required: {
      kind: 'net_worth',
      thresholdCents: NET_WORTH_THRESHOLDS.SILVER,
      label: '$100,000 net worth',
    },
    anyOf: [
      { kind: 'active_vip', label: 'Active VIP subscription' },
      { kind: 'has_listed_stock', label: 'Got a stock you created listed' },
    ],
  },
  GOLD: {
    required: {
      kind: 'net_worth',
      thresholdCents: NET_WORTH_THRESHOLDS.GOLD,
      label: '$1,000,000 net worth',
    },
    anyOf: [
      { kind: 'vip_days', days: 90, label: '3 months of VIP' },
      { kind: 'weekly_top_n', n: 10, label: 'Top 10 on the weekly traders board' },
    ],
  },
  PLATINUM: {
    required: {
      kind: 'net_worth',
      thresholdCents: NET_WORTH_THRESHOLDS.PLATINUM,
      label: '$100,000,000 net worth',
    },
    anyOf: [
      { kind: 'vip_days', days: 365, label: 'A full year of VIP' },
      { kind: 'whale_purchase', label: 'Whale tier purchase ($50+)' },
      // Once awarded for the all-time-top-3 path, the badge sticks
      // forever — Platinum has no revokedAt flow, so dropping out of
      // the top 3 later doesn't strip it.
      { kind: 'all_time_top_n', n: 3, label: 'Top 3 all-time trader (sticky)' },
    ],
  },
  MYTHIC: {
    // Mythic is special — granted/revoked continuously to whoever is
    // currently #1 all-time. The "required" + "anyOf" shape exists
    // here so the UI can render it uniformly with the other tiers.
    required: {
      kind: 'net_worth',
      thresholdCents: 1n,
      label: '#1 all-time trader (transfers continuously)',
    },
    anyOf: [],
  },
};

/**
 * Tier order from lowest to highest. Used by `effectiveBadge()` to
 * pick the user's "best" tier when nothing is explicitly equipped.
 */
const TIER_ORDER: PrestigeTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC'];

/**
 * Pure derivation of which tier renders next to a user's username.
 *
 *   - If `equipped` is set AND the user actually has that tier in
 *     their live set, render the equipped tier (the user's choice
 *     wins).
 *   - Otherwise (equipped is null OR the equipped tier is no longer
 *     live, e.g. Mythic transferred away), render the user's
 *     highest live tier — so a fresh Bronze earner sees it
 *     immediately without explicit equip, and a former Mythic holder
 *     gracefully falls back to the next-best.
 *   - If `liveTiers` is empty, return null (nothing to display).
 */
export function effectiveBadge(
  equipped: PrestigeTier | null,
  liveTiers: PrestigeTier[],
): PrestigeTier | null {
  if (liveTiers.length === 0) return null;
  if (equipped && liveTiers.includes(equipped)) return equipped;
  for (let i = TIER_ORDER.length - 1; i >= 0; i--) {
    const candidate = TIER_ORDER[i];
    if (candidate && liveTiers.includes(candidate)) return candidate;
  }
  return null;
}

/**
 * Thrown when a user attempts to equip a tier they don't own (or
 * don't currently hold, in Mythic's case).
 */
export class BadgeNotEarnedError extends Error {
  readonly code = 'BADGE_NOT_EARNED';
  constructor(readonly tier: PrestigeTier) {
    super(`User does not own tier: ${tier}`);
  }
}

/**
 * Set or clear the user's equipped badge. Validates ownership at
 * write time. For Mythic specifically, the row's `revokedAt` must
 * be null (the user must currently hold the crown, not have held it
 * historically).
 */
export async function setEquippedBadge(
  userId: string,
  tier: PrestigeTier | null,
): Promise<PrestigeTier | null> {
  if (tier !== null) {
    const existing = await defaultPrisma.userBadge.findUnique({
      where: { userId_tier: { userId, tier } },
    });
    if (!existing) throw new BadgeNotEarnedError(tier);
    if (tier === 'MYTHIC' && existing.revokedAt !== null) {
      throw new BadgeNotEarnedError(tier);
    }
  }
  await defaultPrisma.user.update({
    where: { id: userId },
    data: { equippedBadge: tier },
  });
  return tier;
}

export const VIP_TENURE_DAYS = {
  GOLD: 90,
  PLATINUM: 365,
} as const;

/**
 * Net worth = cashBalance + curve sell-out value of every holding.
 * Mirrors the `computeAllTimeTraders` math in leaderboards so
 * peakNetWorthCents and the leaderboard agree on what "net worth"
 * means.
 */
export async function computeNetWorth(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<bigint> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
    },
  });
  if (!user) return 0n;
  let total = user.cashBalance;
  for (const h of user.holdings) {
    if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
      total += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
    }
  }
  return total;
}

/**
 * Award a tier to a user if they don't already have it. Returns true
 * iff a row was created (newly earned). Idempotent — the unique
 * constraint catches re-awards and returns false silently.
 */
export async function awardBadge(
  userId: string,
  tier: PrestigeTier,
  earnedVia: BadgeEarnSource,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<boolean> {
  try {
    await client.userBadge.create({
      data: { userId, tier, earnedVia },
    });
  } catch (err) {
    // P2002: unique constraint violation → already had this tier.
    // Anything else propagates.
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'P2002'
    ) {
      return false;
    }
    throw err;
  }
  // Bell row outside the create's promise chain — broadcasting +
  // websocket fan-out happens at the caller. We just emit the
  // PendingNotification through the helper here.
  await notifyBadgeEarned(client as Prisma.TransactionClient, {
    recipientUserId: userId,
    tier,
    earnedVia,
  });
  return true;
}

/**
 * Per-tier evaluation context — fetched once at the top of
 * `checkAndAwardPersistentTiers` and reused across every tier check.
 * Bundling this is materially cheaper than re-querying for each
 * tier; the leaderboard rank lookups especially are non-trivial.
 */
type TierEvalContext = {
  peakNetWorthCents: bigint;
  cumulativeVipDays: number;
  isVipNow: boolean;
  hasAnyCompletedPurchase: boolean;
  hasWhalePurchase: boolean;
  hasListedStock: boolean;
  weeklyTraderRank: number | null; // 1-indexed; null if outside top 50
  allTimeTraderRank: number | null; // 1-indexed; null if outside top 50
};

const LEADERBOARD_RANK_LOOKAHEAD = 50;

/**
 * Walk Bronze / Silver / Gold / Platinum and award any newly-earned
 * tiers to the user. Each tier is gated by:
 *   - REQUIRED net-worth floor (must be at or above), AND
 *   - at least one ANY-OF condition (any single match wins the tier).
 *
 * Called from: trade completion (after peak net worth update),
 * Stripe pack/VIP webhook handlers, and the daily tenure job (after
 * incrementing cumulativeVipDays). NOT used for Mythic — Mythic uses
 * `recomputeMythic` because it transfers continuously.
 */
export async function checkAndAwardPersistentTiers(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      cumulativeVipDays: true,
      peakNetWorthCents: true,
      badges: { select: { tier: true } },
      subscription: { select: { status: true, currentPeriodEnd: true } },
    },
  });
  if (!user) return;

  const owned = new Set<PrestigeTier>(user.badges.map((b) => b.tier));
  // Skip the whole eval when the user already has every persistent tier.
  const allOwned = (['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'] as const).every((t) => owned.has(t));
  if (allOwned) return;

  const ctx = await buildTierEvalContext(userId, user, client);

  for (const tier of ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'] as const) {
    if (owned.has(tier)) continue;
    const req = TIER_REQUIREMENTS[tier];
    // Required floor — check first, short-circuit on miss.
    if (!evaluateRequired(req.required, ctx)) continue;
    // anyOf — find the first matching path. The path drives earnedVia,
    // so iteration order matters: list paid paths first if you want
    // PAID to be the recorded source over GRIND when both match.
    const matched = req.anyOf.find((cond) => evaluateAnyOf(cond, ctx));
    if (!matched) continue;
    await awardBadge(userId, tier, earnSourceForCondition(matched), client);
  }
}

async function buildTierEvalContext(
  userId: string,
  user: {
    cumulativeVipDays: number;
    peakNetWorthCents: bigint;
    subscription: { status: string; currentPeriodEnd: Date } | null;
  },
  client: PrismaClient | Prisma.TransactionClient,
): Promise<TierEvalContext> {
  const isVipNow =
    user.subscription?.status === 'ACTIVE' && user.subscription.currentPeriodEnd > new Date();

  const [
    completedPurchaseCount,
    whalePurchaseCount,
    listedStockCount,
    weeklyTraderRank,
    allTimeTraderRank,
  ] = await Promise.all([
    client.purchase.count({ where: { userId, status: 'COMPLETED' } }),
    // Whale tier = PACK_4999 ($49.99) or PACK_9999 ($99.99). We accept
    // either as the platinum-level paid path.
    client.purchase.count({
      where: {
        userId,
        status: 'COMPLETED',
        packTier: { in: ['PACK_4999', 'PACK_9999'] },
      },
    }),
    client.stock.count({ where: { creatorId: userId, status: 'LISTED' } }),
    computeUserWeeklyTraderRank(userId, client),
    computeUserAllTimeTraderRank(userId, client),
  ]);

  return {
    peakNetWorthCents: user.peakNetWorthCents,
    cumulativeVipDays: user.cumulativeVipDays,
    isVipNow,
    hasAnyCompletedPurchase: completedPurchaseCount > 0 || isVipNow,
    hasWhalePurchase: whalePurchaseCount > 0,
    hasListedStock: listedStockCount > 0,
    weeklyTraderRank,
    allTimeTraderRank,
  };
}

function evaluateRequired(cond: RequiredCondition, ctx: TierEvalContext): boolean {
  switch (cond.kind) {
    case 'net_worth':
      return ctx.peakNetWorthCents >= cond.thresholdCents;
  }
}

function evaluateAnyOf(cond: AnyOfCondition, ctx: TierEvalContext): boolean {
  switch (cond.kind) {
    case 'any_purchase':
      return ctx.hasAnyCompletedPurchase;
    case 'active_vip':
      return ctx.isVipNow;
    case 'vip_days':
      return ctx.cumulativeVipDays >= cond.days;
    case 'has_listed_stock':
      return ctx.hasListedStock;
    case 'whale_purchase':
      return ctx.hasWhalePurchase;
    case 'weekly_top_n':
      return ctx.weeklyTraderRank !== null && ctx.weeklyTraderRank <= cond.n;
    case 'all_time_top_n':
      return ctx.allTimeTraderRank !== null && ctx.allTimeTraderRank <= cond.n;
  }
}

/**
 * Map an `anyOf` match to the persisted `earnedVia` enum.
 * Net-worth-style accomplishments → GRIND. Anything that involves
 * money → PAID. Mixed cases are uncommon enough we don't bother
 * re-deriving HYBRID per evaluation; it's set when the older
 * "either path" code awarded a tier with both paths met. The new
 * structure picks the FIRST matching path, so HYBRID only shows
 * up as legacy data.
 */
function earnSourceForCondition(cond: AnyOfCondition): BadgeEarnSource {
  switch (cond.kind) {
    case 'any_purchase':
    case 'active_vip':
    case 'vip_days':
    case 'whale_purchase':
      return 'PAID';
    case 'has_listed_stock':
    case 'weekly_top_n':
    case 'all_time_top_n':
      return 'GRIND';
  }
}

/**
 * Compute the user's current rank on the weekly traders board, or
 * null if they're outside the top `LEADERBOARD_RANK_LOOKAHEAD`. Mirrors
 * the leaderboards service's "weekly net-worth gain" sort but is
 * deliberately inlined here so the badge eval doesn't depend on the
 * leaderboards service's caching layer (which has request-context
 * coupling we don't want to drag into every webhook + trade).
 */
async function computeUserWeeklyTraderRank(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient,
): Promise<number | null> {
  // Find the start of the current ISO week (Monday 00:00 UTC) — the
  // weekly leaderboard window. We don't need the snapshot, just the
  // top traders by net worth gained this week.
  const weekStart = startOfIsoWeek(new Date());
  // Pull the snapshotted "net worth at week start" for the top users
  // and compute current net worth in JS — same approach the
  // leaderboards service uses. For the badge check we only care if
  // the user is in the top N, so capping the candidate set is fine.
  const candidates = await client.user.findMany({
    where: { isBanned: false, isDeleted: false, systemAccount: false },
    select: {
      id: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
      netWorthSnapshots: {
        where: { weekStart },
        select: { netWorthCents: true },
        take: 1,
      },
    },
  });
  if (candidates.length === 0) return null;

  const ranked = candidates
    .map((u) => {
      let current = u.cashBalance;
      for (const h of u.holdings) {
        if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
          current += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
        }
      }
      const startOfWeek = u.netWorthSnapshots[0]?.netWorthCents ?? current;
      const gain = current - startOfWeek;
      return { id: u.id, gain };
    })
    .sort((a, b) => (a.gain > b.gain ? -1 : a.gain < b.gain ? 1 : 0))
    .slice(0, LEADERBOARD_RANK_LOOKAHEAD);

  const idx = ranked.findIndex((r) => r.id === userId);
  return idx >= 0 ? idx + 1 : null;
}

/**
 * Compute the user's current rank on the all-time net-worth board,
 * or null if outside the top `LEADERBOARD_RANK_LOOKAHEAD`. Used by
 * the Platinum "top 3 all-time" path.
 */
async function computeUserAllTimeTraderRank(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient,
): Promise<number | null> {
  const candidates = await client.user.findMany({
    where: { isBanned: false, isDeleted: false, systemAccount: false },
    select: {
      id: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
    },
  });
  if (candidates.length === 0) return null;
  const ranked = candidates
    .map((u) => {
      let total = u.cashBalance;
      for (const h of u.holdings) {
        if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
          total += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
        }
      }
      return { id: u.id, total };
    })
    .sort((a, b) => (a.total > b.total ? -1 : a.total < b.total ? 1 : 0))
    .slice(0, LEADERBOARD_RANK_LOOKAHEAD);

  const idx = ranked.findIndex((r) => r.id === userId);
  return idx >= 0 ? idx + 1 : null;
}

function startOfIsoWeek(d: Date): Date {
  const day = d.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = (day + 6) % 7; // days since Monday
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - diff);
  monday.setUTCHours(0, 0, 0, 0);
  return monday;
}

/**
 * Update peakNetWorthCents if the user's current net worth exceeds
 * it. Called after every trade. Returns the new peak (post-update,
 * or unchanged) so the caller can decide whether to checkAndAward.
 */
export async function bumpPeakNetWorth(
  userId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<bigint> {
  const current = await computeNetWorth(userId, client);
  // Conditional update: only bump if current > peak. Atomic via the
  // WHERE clause — no read-modify-write race.
  await client.user.updateMany({
    where: { id: userId, peakNetWorthCents: { lt: current } },
    data: { peakNetWorthCents: current },
  });
  return current;
}

/**
 * Cheap pre-check: would `traderUserId`'s net worth plausibly
 * threaten the current Mythic holder? Returns true when:
 *   - There's no current Mythic holder (anyone can win), OR
 *   - The trader's net worth is within 10% of the current Mythic
 *     holder's net worth (or above it).
 *
 * Used to gate `recomputeMythic` so we don't do the global pass on
 * every trade. The 10% margin gives us slack against drift between
 * the last recompute and the current trader's read.
 */
export async function couldChallengeMythic(traderUserId: string): Promise<boolean> {
  const currentMythic = await defaultPrisma.userBadge.findFirst({
    where: { tier: 'MYTHIC', revokedAt: null },
    select: { userId: true },
  });
  if (!currentMythic) return true;
  if (currentMythic.userId === traderUserId) return true;
  const [traderNetWorth, holderNetWorth] = await Promise.all([
    computeNetWorth(traderUserId),
    computeNetWorth(currentMythic.userId),
  ]);
  if (traderNetWorth >= holderNetWorth) return true;
  // Within 10%: scale by 11/10 to keep BigInt math.
  return traderNetWorth * 11n >= holderNetWorth * 10n;
}

/**
 * Recompute the current Mythic holder. Called after every trade
 * (and after balance changes that could shift the all-time #1).
 *
 * Behavior:
 *   - Find the current top trader by all-time net worth.
 *   - If they already hold Mythic (revokedAt = null), no-op.
 *   - Otherwise: stamp the previous holder's row as revokedAt=now,
 *     upsert the new holder's row to active.
 *
 * Notifications fire AFTER the transaction commits so a DB hiccup
 * doesn't double-fire bells. Mythic-lost is a punch-in-the-gut
 * notification (drives the previous holder back to compete);
 * Mythic-earned is the celebration.
 */
export async function recomputeMythic(): Promise<void> {
  // Fetch the current candidate cheaply: top user by net worth.
  // We compute net worth in JS to mirror the leaderboard math
  // exactly. At launch scale this is fine; at 10k DAU we'd gate by
  // "could plausibly threaten #1" before doing the full pass.
  const candidates = await defaultPrisma.user.findMany({
    where: { isBanned: false, isDeleted: false, systemAccount: false },
    select: {
      id: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
    },
  });
  if (candidates.length === 0) return;
  let topId: string | null = null;
  let topNetWorth = -1n;
  for (const u of candidates) {
    let total = u.cashBalance;
    for (const h of u.holdings) {
      if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
        total += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
      }
    }
    if (total > topNetWorth) {
      topNetWorth = total;
      topId = u.id;
    }
  }
  if (!topId) return;

  // Net worth must be positive to qualify for Mythic. A user at 0 or
  // negative isn't really #1 in any meaningful sense.
  if (topNetWorth <= 0n) return;

  const currentMythic = await defaultPrisma.userBadge.findFirst({
    where: { tier: 'MYTHIC', revokedAt: null },
  });
  if (currentMythic?.userId === topId) return;

  let pendingNotifs: PendingNotification[] = [];
  await defaultPrisma.$transaction(async (tx) => {
    if (currentMythic) {
      await tx.userBadge.update({
        where: { id: currentMythic.id },
        data: { revokedAt: new Date() },
      });
    }
    // Upsert: a user who held Mythic before, lost it, and is back at
    // #1 keeps their original row (earnedAt preserved as their
    // "first time on the throne" date) and gets revokedAt cleared.
    await tx.userBadge.upsert({
      where: { userId_tier: { userId: topId, tier: 'MYTHIC' } },
      create: { userId: topId, tier: 'MYTHIC', earnedVia: 'GRIND' },
      update: { revokedAt: null },
    });
    // Bell rows inside the transaction so they survive a rollback.
    if (currentMythic) {
      const lostNotifs = await notifyMythicLost(tx, {
        recipientUserId: currentMythic.userId,
        newHolderUserId: topId,
      });
      pendingNotifs = pendingNotifs.concat(lostNotifs);
    }
    const earnedNotifs = await notifyMythicEarned(tx, {
      recipientUserId: topId,
      previousHolderUserId: currentMythic?.userId ?? null,
    });
    pendingNotifs = pendingNotifs.concat(earnedNotifs);
  });

  // Caller (trade flow) is responsible for the socket broadcast —
  // we expose the pending list via a separate helper rather than
  // broadcasting from here so all "after trade commit" notifications
  // fan out from one place.
  if (pendingNotifs.length > 0) {
    const { broadcastNotificationNew } = await import('../sockets/broadcast.js');
    for (const p of pendingNotifs) {
      broadcastNotificationNew(p.recipientUserId, p.notification);
    }
  }
}

/**
 * Per-user requirement snapshot for one tier — drives the inline
 * progress card AND the "Requirements" popup. Covers earned and
 * locked tiers uniformly so the UI doesn't branch on owned-ness for
 * the criteria copy.
 *
 *   - `required`: the hard floor. `progress` is 0-100 (always 100
 *     when met); `current` + `target` are formatted strings (e.g.
 *     "$42,500" / "$25,000") so the UI doesn't reformat BigInt.
 *   - `anyOf`: every supplemental path with its label + met flag.
 *     The user only needs ONE met to qualify.
 */
export type TierProgress = {
  tier: PrestigeTier;
  owned: boolean;
  earnedAt: string | null;
  earnedVia: BadgeEarnSource | null;
  required: {
    label: string;
    current: string;
    target: string;
    progress: number;
    met: boolean;
  };
  anyOf: Array<{
    label: string;
    met: boolean;
  }>;
};

export type MyBadgeProgressResponse = {
  tiers: TierProgress[];
  /** The tier the user explicitly equipped (nullable). */
  equippedBadge: PrestigeTier | null;
  /** Server-derived: equipped if owned, else highest live tier. */
  effectiveBadge: PrestigeTier | null;
};

export async function getMyBadgeProgress(userId: string): Promise<MyBadgeProgressResponse> {
  const user = await defaultPrisma.user.findUnique({
    where: { id: userId },
    select: {
      cumulativeVipDays: true,
      peakNetWorthCents: true,
      equippedBadge: true,
      badges: {
        select: { tier: true, earnedAt: true, earnedVia: true, revokedAt: true },
      },
      subscription: { select: { status: true, currentPeriodEnd: true } },
    },
  });
  if (!user) return { tiers: [], equippedBadge: null, effectiveBadge: null };

  const ctx = await buildTierEvalContext(userId, user, defaultPrisma);

  const ownedBy = new Map(user.badges.map((b) => [b.tier, b]));
  const liveTiers = user.badges
    .filter((b) => !(b.tier === 'MYTHIC' && b.revokedAt !== null))
    .map((b) => b.tier);

  function progressCents(num: bigint, denom: bigint): number {
    if (denom <= 0n) return 100;
    if (num >= denom) return 100;
    return Number((num * 10_000n) / denom) / 100;
  }
  function dollars(cents: bigint): string {
    const whole = cents / 100n;
    return `$${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }

  const tiers: PrestigeTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC'];
  const tierProgress = tiers.map((tier): TierProgress => {
    const row = ownedBy.get(tier);
    const req = TIER_REQUIREMENTS[tier];
    const owned = row ? (tier === 'MYTHIC' ? row.revokedAt === null : true) : false;

    const requiredMet =
      req.required.kind === 'net_worth'
        ? ctx.peakNetWorthCents >= req.required.thresholdCents
        : false;
    const requiredCurrent = req.required.kind === 'net_worth' ? dollars(ctx.peakNetWorthCents) : '';
    const requiredTarget =
      req.required.kind === 'net_worth' ? dollars(req.required.thresholdCents) : '';
    const requiredProgress =
      req.required.kind === 'net_worth'
        ? progressCents(ctx.peakNetWorthCents, req.required.thresholdCents)
        : owned
          ? 100
          : 0;

    return {
      tier,
      owned,
      earnedAt: row ? row.earnedAt.toISOString() : null,
      earnedVia: row?.earnedVia ?? null,
      required: {
        label: req.required.label,
        current: requiredCurrent,
        target: requiredTarget,
        progress: requiredProgress,
        met: requiredMet,
      },
      anyOf: req.anyOf.map((cond) => ({
        label: cond.label,
        met: evaluateAnyOf(cond, ctx),
      })),
    };
  });

  return {
    tiers: tierProgress,
    equippedBadge: user.equippedBadge,
    effectiveBadge: effectiveBadge(user.equippedBadge, liveTiers),
  };
}
