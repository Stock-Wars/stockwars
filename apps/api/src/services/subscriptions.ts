import type { Prisma, PrismaClient, SubscriptionPlan, SubscriptionStatus } from '@stockwars/db';
import type Stripe from 'stripe';
import { NoActiveSubscriptionError } from '../lib/errors.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';
import { getStripe } from '../lib/stripe.js';

/**
 * Phase 7: subscription mirror service.
 *
 * Stripe is the source of truth for subscription lifecycle. Webhooks
 * call `upsertSubscriptionFromStripe()` on every relevant event so the
 * local mirror stays fresh. Reads (`isVip`, `getMySubscription`) hit
 * Postgres only — calling Stripe on every protected route would be
 * unworkable.
 */

function statusFromStripe(value: Stripe.Subscription.Status): SubscriptionStatus {
  switch (value) {
    case 'active':
    case 'trialing':
      return 'ACTIVE';
    case 'past_due':
      return 'PAST_DUE';
    case 'canceled':
      return 'CANCELED';
    case 'unpaid':
      return 'UNPAID';
    case 'incomplete':
      return 'INCOMPLETE';
    case 'incomplete_expired':
      return 'INCOMPLETE_EXPIRED';
    default:
      return 'INCOMPLETE';
  }
}

function planFromStripe(sub: Stripe.Subscription): SubscriptionPlan {
  // Stripe Price object exposes `recurring.interval` for monthly/yearly.
  const item = sub.items.data[0];
  const interval = item?.price.recurring?.interval;
  return interval === 'year' ? 'VIP_YEARLY' : 'VIP_MONTHLY';
}

export type UpsertSubscriptionInput = {
  userId: string;
  stripeSubscription: Stripe.Subscription;
};

/**
 * Idempotent — webhooks may arrive out of order or be retried, so the
 * upsert always reflects the LATEST snapshot Stripe sent. Subscription
 * rows are keyed by userId (one per user max).
 */
export async function upsertSubscriptionFromStripe(
  input: UpsertSubscriptionInput,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  const sub = input.stripeSubscription;
  const status = statusFromStripe(sub.status);
  const plan = planFromStripe(sub);
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;

  const data = {
    userId: input.userId,
    stripeSubscriptionId: sub.id,
    stripeCustomerId: customerId,
    status,
    plan,
    currentPeriodStart: new Date(sub.current_period_start * 1000),
    currentPeriodEnd: new Date(sub.current_period_end * 1000),
    cancelAtPeriodEnd: sub.cancel_at_period_end ?? false,
    canceledAt: sub.canceled_at ? new Date(sub.canceled_at * 1000) : null,
    trialEnd: sub.trial_end ? new Date(sub.trial_end * 1000) : null,
  };

  await client.subscription.upsert({
    where: { userId: input.userId },
    create: data,
    update: data,
  });
}

/**
 * Idempotently apply the +365 `cumulativeVipDays` grant for a yearly
 * VIP period. Compare-and-swap against `Subscription.lastYearlyGrantPeriodStart`:
 * only the first caller to claim a given `currentPeriodStart` wins
 * the conditional update and applies the grant. Subsequent calls for
 * the same period (e.g. the webhook landing after the result-poll
 * endpoint already self-healed) are no-ops.
 *
 * Returns `true` iff the grant was applied — useful for callers that
 * want to chain badge work or notifications only on the actual credit.
 */
export async function applyYearlyGrantIfNeeded(
  userId: string,
  currentPeriodStart: Date,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<boolean> {
  // Atomic CAS: matches the row only when no prior grant has stamped
  // a >= periodStart. Postgres's row-level UPDATE lock + per-row WHERE
  // re-evaluation makes this race-safe across concurrent callers.
  const result = await client.subscription.updateMany({
    where: {
      userId,
      OR: [
        { lastYearlyGrantPeriodStart: null },
        { lastYearlyGrantPeriodStart: { lt: currentPeriodStart } },
      ],
    },
    data: { lastYearlyGrantPeriodStart: currentPeriodStart },
  });
  if (result.count === 0) return false;
  await client.user.update({
    where: { id: userId },
    data: { cumulativeVipDays: { increment: 365 } },
  });
  return true;
}

/**
 * Mark CANCELED locally when Stripe fires `customer.subscription.deleted`.
 * `currentPeriodEnd` stays put — the user paid through that date and the
 * VIP perk check honors it (CANCELED + currentPeriodEnd in the future
 * still reads as VIP). This matches Stripe's "cancel at period end"
 * default flow.
 */
export async function markSubscriptionCanceledFromStripe(
  stripeSubscriptionId: string,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<void> {
  await client.subscription.updateMany({
    where: { stripeSubscriptionId },
    data: {
      status: 'CANCELED',
      canceledAt: new Date(),
      cancelAtPeriodEnd: false,
    },
  });
}

/**
 * Cancel-at-period-end. The user keeps VIP through `currentPeriodEnd`,
 * Stripe stops billing at the end of the period. The local row is
 * synced via the `customer.subscription.updated` webhook that fires
 * immediately after.
 */
export async function cancelMySubscription(userId: string): Promise<void> {
  const stripe = getStripe();
  const sub = await defaultPrisma.subscription.findUnique({ where: { userId } });
  if (!sub) throw new NoActiveSubscriptionError();
  if (sub.status === 'CANCELED' || sub.status === 'INCOMPLETE_EXPIRED') {
    throw new NoActiveSubscriptionError();
  }
  if (!stripe) {
    // Local-only cancel for environments without Stripe (dev). Sets the
    // flag so the UI can render correctly even though no remote action
    // happened.
    await defaultPrisma.subscription.update({
      where: { userId },
      data: { cancelAtPeriodEnd: true },
    });
    return;
  }
  await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });
}

/**
 * Reverse a cancel-at-period-end. Only valid while still inside the
 * paid period — Stripe rejects after period end.
 */
export async function resumeMySubscription(userId: string): Promise<void> {
  const stripe = getStripe();
  const sub = await defaultPrisma.subscription.findUnique({ where: { userId } });
  if (!sub) throw new NoActiveSubscriptionError();
  if (!stripe) {
    await defaultPrisma.subscription.update({
      where: { userId },
      data: { cancelAtPeriodEnd: false },
    });
    return;
  }
  await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    cancel_at_period_end: false,
  });
}

export type MySubscriptionStatus = {
  status: SubscriptionStatus;
  plan: SubscriptionPlan;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  trialEnd: string | null;
} | null;

export async function getMySubscription(userId: string): Promise<MySubscriptionStatus> {
  const sub = await defaultPrisma.subscription.findUnique({ where: { userId } });
  if (!sub) return null;
  return {
    status: sub.status,
    plan: sub.plan,
    currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    canceledAt: sub.canceledAt?.toISOString() ?? null,
    trialEnd: sub.trialEnd?.toISOString() ?? null,
  };
}
