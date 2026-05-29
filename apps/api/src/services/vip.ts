import { prisma } from '../lib/prisma.js';

/**
 * Phase 7: hot-path VIP check.
 *
 * Reads only the local Subscription mirror — Stripe is the source of
 * truth, but webhook upserts keep the mirror fresh enough for hot-path
 * gating (trade fee, creation cap). Three guards:
 *  1. status === 'ACTIVE' (PAST_DUE / CANCELED / INCOMPLETE all read
 *     as not-VIP — PAST_DUE is the dunning grace where Stripe is still
 *     retrying, but we revoke perks immediately so a card-decline
 *     attack can't farm VIP fees).
 *  2. currentPeriodEnd > now() — defense against webhook lag. A sub
 *     that's technically expired but hasn't received the deletion
 *     event yet reads as not-VIP, never the other way around.
 *  3. The user-isn't-banned case is handled at the route layer — by
 *     the time we get here, banned users are already 403'd out.
 *
 * Cancel-at-period-end users keep their VIP perks: they remain
 * status='ACTIVE' locally until Stripe fires `customer.subscription.deleted`
 * at the period boundary, which flips us to CANCELED.
 *
 * Always called OUTSIDE Prisma `$transaction` blocks. An earlier draft
 * exposed an `isVipTx(tx, userId)` form that read inside the caller's
 * transaction; it inflated Postgres SERIALIZABLE predicate-lock
 * footprints and conflicted with applyBalanceChange's cashBalance
 * updates. Hot-path callers (trades, stock creation) snapshot the
 * boolean before opening their transaction.
 */
export async function isVip(userId: string): Promise<boolean> {
  const sub = await prisma.subscription.findUnique({
    where: { userId },
    select: { status: true, currentPeriodEnd: true },
  });
  if (!sub) return false;
  if (sub.status !== 'ACTIVE') return false;
  if (sub.currentPeriodEnd <= new Date()) return false;
  return true;
}
