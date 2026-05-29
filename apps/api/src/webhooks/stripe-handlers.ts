import { CURRENCY_PACK_REWARDS, type CurrencyPackTier } from '@stockwars/config';
import type { Prisma } from '@stockwars/db';
import type { FastifyBaseLogger } from 'fastify';
import type Stripe from 'stripe';
import { prisma } from '../lib/prisma.js';
import { getStripe } from '../lib/stripe.js';
import { checkAndAwardPersistentTiers } from '../services/badges.js';
import { applyBalanceChange } from '../services/balance.js';
import {
  sendPaymentFailedEmail,
  sendPurchaseReceiptEmail,
  sendRefundConfirmationEmail,
  sendSubscriptionReceiptEmail,
} from '../services/billing-emails.js';
import { grantCosmetic, revokeCosmetic } from '../services/cosmetics.js';
import { type PendingNotification, notifyPurchaseCompleted } from '../services/notifications.js';
import {
  applyYearlyGrantIfNeeded,
  markSubscriptionCanceledFromStripe,
  upsertSubscriptionFromStripe,
} from '../services/subscriptions.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';

/**
 * Phase 7 Stripe webhook dispatch.
 *
 * Each handler is structured to be idempotent on its own — even though
 * the route layer dedupes on `event.id`, individual handlers should
 * survive double-invocation cleanly. The defenses:
 *  - currency pack: `applyBalanceChange` is idempotent on
 *    `externalRef = purchase:<id>`, AND Purchase.stripeCheckoutId is
 *    @unique so the upsert short-circuits on the second run.
 *  - subscription: upsert on userId — every event re-syncs the latest
 *    snapshot.
 *  - refund: `applyBalanceChange` is idempotent on
 *    `externalRef = refund:<chargeId>`.
 *
 * `cosmeticId` validation lives inside grantCosmetic — passing a
 * malformed id is a no-op rather than an error.
 */

export type StripeHandlerContext = {
  log: FastifyBaseLogger;
};

const PACK_TIERS = new Set<string>([
  'PACK_099',
  'PACK_199',
  'PACK_499',
  'PACK_999',
  'PACK_1999',
  'PACK_4999',
  'PACK_9999',
]);

function asPackTier(value: unknown): CurrencyPackTier | null {
  return typeof value === 'string' && PACK_TIERS.has(value) ? (value as CurrencyPackTier) : null;
}

function chargeIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const charge = invoice.charge;
  if (typeof charge === 'string') return charge;
  if (charge && typeof charge === 'object') return charge.id;
  return null;
}

function paymentIntentIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const pi = invoice.payment_intent;
  if (typeof pi === 'string') return pi;
  if (pi && typeof pi === 'object') return pi.id;
  return null;
}

function subscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const sub = invoice.subscription;
  if (typeof sub === 'string') return sub;
  if (sub && typeof sub === 'object') return sub.id;
  return null;
}

export async function handleStripeEvent(
  event: Stripe.Event,
  ctx: StripeHandlerContext,
): Promise<void> {
  switch (event.type) {
    case 'checkout.session.completed':
      return handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session, ctx);
    case 'invoice.paid':
      return handleInvoicePaid(event.data.object as Stripe.Invoice, ctx);
    case 'invoice.payment_failed':
      return handleInvoiceFailed(event.data.object as Stripe.Invoice, ctx);
    case 'customer.subscription.updated':
      return handleSubscriptionUpdated(event.data.object as Stripe.Subscription, ctx);
    case 'customer.subscription.deleted':
      return handleSubscriptionDeleted(event.data.object as Stripe.Subscription, ctx);
    case 'charge.refunded':
      return handleChargeRefunded(event.data.object as Stripe.Charge, ctx);
    default:
      ctx.log.debug({ eventId: event.id, eventType: event.type }, '[stripe-webhook] ignored event');
      return;
  }
}

/**
 * One-time purchases (currency packs) and subscription session
 * creation. For subscription mode, the Subscription row gets seeded
 * here AND the subsequent `invoice.paid` runs the renewal-style upsert
 * — both end up calling the same upsert helper, so order doesn't
 * matter.
 */
async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session,
  ctx: StripeHandlerContext,
): Promise<void> {
  const userId = session.metadata?.userId;
  if (!userId) {
    ctx.log.warn(
      { sessionId: session.id },
      '[stripe-webhook] checkout.session.completed missing userId metadata',
    );
    return;
  }

  if (session.mode === 'subscription') {
    // The actual subscription state arrives via invoice.paid +
    // customer.subscription.* events. Pull the sub object once here
    // so the local mirror exists even if the lifecycle events come
    // in before invoke.paid.
    const stripe = getStripe();
    const subId = typeof session.subscription === 'string' ? session.subscription : null;
    if (stripe && subId) {
      const sub = await stripe.subscriptions.retrieve(subId);
      await upsertSubscriptionFromStripe({ userId, stripeSubscription: sub });
      // Phase 7 follow-on: VIP_YEARLY grants 365 days of cumulative
      // tenure instantly on first checkout. The daily VIP-tenure job
      // skips VIP_YEARLY users so this isn't double-credited. Yearly
      // renewals re-credit 365 in handleInvoicePaid. The grant is
      // CAS-keyed by current_period_start — both this handler and the
      // post-checkout result endpoint can safely call it without
      // double-crediting the same period.
      const isYearly = sub.items.data[0]?.price.recurring?.interval === 'year';
      if (isYearly) {
        await applyYearlyGrantIfNeeded(userId, new Date(sub.current_period_start * 1000));
      }
    }
    // Tier check for both monthly + yearly: paid-path Bronze/Silver
    // light up immediately, plus Gold/Platinum if yearly + cumulative
    // tenure now ≥ 90 / 365 (already-VIP user re-subbed yearly etc.).
    await checkAndAwardPersistentTiers(userId).catch(() => {
      /* badge work is best-effort */
    });
    return;
  }

  if (session.mode !== 'payment') return;

  const tier = asPackTier(session.metadata?.packTier);
  if (!tier) {
    ctx.log.warn(
      { sessionId: session.id, tier: session.metadata?.packTier },
      '[stripe-webhook] checkout.session.completed missing or invalid packTier metadata',
    );
    return;
  }
  const reward = CURRENCY_PACK_REWARDS[tier];
  const amountCents = session.amount_total ?? reward.priceCents;

  const paymentIntentId =
    typeof session.payment_intent === 'string'
      ? session.payment_intent
      : (session.payment_intent?.id ?? null);

  // One transaction: Purchase + applyBalanceChange + SpendingLedger +
  // optional cosmetic grant + bell-notification row. Idempotent overall
  // via the @unique stripeCheckoutId — Stripe retry hits the upsert
  // and short-circuits.
  let pendingNotifs: PendingNotification[] = [];
  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.purchase.findUnique({
      where: { stripeCheckoutId: session.id },
    });
    if (existing && existing.status === 'COMPLETED') return;

    const purchase = existing
      ? await tx.purchase.update({
          where: { id: existing.id },
          data: {
            status: 'COMPLETED',
            stripePaymentIntentId: paymentIntentId,
            amountCents,
            packTier: tier,
            cashGrantedCents: reward.cashCents,
            cosmeticGranted: reward.cosmetic ?? null,
          },
        })
      : await tx.purchase.create({
          data: {
            userId,
            stripeCheckoutId: session.id,
            stripePaymentIntentId: paymentIntentId,
            amountCents,
            status: 'COMPLETED',
            packTier: tier,
            cashGrantedCents: reward.cashCents,
            cosmeticGranted: reward.cosmetic ?? null,
          },
        });

    await applyBalanceChange(
      {
        userId,
        amountCents: reward.cashCents,
        reason: 'STRIPE_PURCHASE',
        externalRef: `purchase:${purchase.id}`,
        metadata: { tier, sessionId: session.id, paymentIntentId },
      },
      tx,
    );

    if (reward.cosmetic) {
      await grantCosmetic(userId, reward.cosmetic, tx);
    }

    pendingNotifs = await notifyPurchaseCompleted(tx, {
      kind: 'pack',
      recipientUserId: userId,
      packLabel: reward.label,
      cashCents: reward.cashCents,
      cosmeticGranted: reward.cosmetic ?? null,
    });
  });

  // Bell broadcast + email outside the transaction — slow remote
  // calls, don't need atomicity with the cash grant.
  for (const p of pendingNotifs) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  await sendPurchaseReceiptEmail(
    userId,
    {
      packLabel: reward.label,
      amountCents,
      cashGrantedCents: reward.cashCents,
      bonusPct: reward.bonusPct,
      cosmeticGranted: reward.cosmetic ?? null,
      receiptUrl: null,
    },
    ctx.log,
  );

  // Phase 7 follow-on: pack purchase satisfies the Bronze paid path.
  // Best-effort — failure here doesn't roll back the cash grant.
  await checkAndAwardPersistentTiers(userId).catch(() => {
    /* badge work is best-effort */
  });
}

/**
 * Subscription invoice paid — first invoice on a new sub, or a
 * renewal. Re-upsert the subscription so currentPeriodEnd reflects the
 * new billing period.
 */
async function handleInvoicePaid(
  invoice: Stripe.Invoice,
  ctx: StripeHandlerContext,
): Promise<void> {
  const subId = subscriptionIdFromInvoice(invoice);
  if (!subId) return;

  const stripe = getStripe();
  if (!stripe) return;

  const sub = await stripe.subscriptions.retrieve(subId);
  const userId = (sub.metadata?.userId as string | undefined) ?? null;
  if (!userId) {
    ctx.log.warn({ subId }, '[stripe-webhook] invoice.paid: subscription missing userId metadata');
    return;
  }

  const isRenewal = invoice.billing_reason === 'subscription_cycle';
  const plan: 'VIP_MONTHLY' | 'VIP_YEARLY' =
    sub.items.data[0]?.price.recurring?.interval === 'year' ? 'VIP_YEARLY' : 'VIP_MONTHLY';
  const currentPeriodEnd = new Date(sub.current_period_end * 1000);

  await upsertSubscriptionFromStripe({ userId, stripeSubscription: sub });

  // Phase 7 follow-on: yearly RENEWAL re-credits 365 days of
  // cumulative tenure. The CAS helper handles idempotency by
  // comparing `current_period_start` against the last grant — the
  // initial-checkout path above stamps it on first checkout, this
  // path stamps it on each renewal. The `subscription_cycle` gate
  // is now defense-in-depth (the helper would no-op anyway since
  // periodStart hasn't advanced between invoice.paid events fired
  // for the same period), but we keep it so we don't even hit the
  // CAS for non-cycle invoices.
  if (plan === 'VIP_YEARLY' && isRenewal) {
    await applyYearlyGrantIfNeeded(userId, new Date(sub.current_period_start * 1000));
  }

  // Tier check after sub state is fresh — VIP path lights up Silver
  // immediately, plus Gold/Platinum once tenure crosses thresholds.
  await checkAndAwardPersistentTiers(userId).catch(() => {
    /* badge work is best-effort */
  });

  // Bell row inside its own short transaction — the upsert above already
  // committed; this is just the notification. Broadcast after commit.
  const notifs = await prisma.$transaction(async (tx) =>
    notifyPurchaseCompleted(tx, {
      kind: isRenewal ? 'vip_renewed' : 'vip_started',
      recipientUserId: userId,
      plan,
      currentPeriodEnd,
    }),
  );
  for (const p of notifs) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  await sendSubscriptionReceiptEmail(
    userId,
    {
      amountCents: invoice.amount_paid,
      plan,
      currentPeriodEnd: currentPeriodEnd.toISOString(),
      isRenewal,
      receiptUrl: invoice.hosted_invoice_url ?? null,
    },
    ctx.log,
  );

  // Free side-effect: invoice has charge id, useful for refund matching.
  void chargeIdFromInvoice(invoice);
  void paymentIntentIdFromInvoice(invoice);
}

async function handleInvoiceFailed(
  invoice: Stripe.Invoice,
  ctx: StripeHandlerContext,
): Promise<void> {
  const subId = subscriptionIdFromInvoice(invoice);
  if (!subId) return;
  const stripe = getStripe();
  if (!stripe) return;
  const sub = await stripe.subscriptions.retrieve(subId);
  const userId = sub.metadata?.userId as string | undefined;
  if (!userId) return;
  await upsertSubscriptionFromStripe({ userId, stripeSubscription: sub });
  await sendPaymentFailedEmail(userId, {}, ctx.log);
}

async function handleSubscriptionUpdated(
  sub: Stripe.Subscription,
  ctx: StripeHandlerContext,
): Promise<void> {
  const userId = sub.metadata?.userId as string | undefined;
  if (!userId) {
    ctx.log.warn(
      { subId: sub.id },
      '[stripe-webhook] customer.subscription.updated: missing userId metadata',
    );
    return;
  }
  await upsertSubscriptionFromStripe({ userId, stripeSubscription: sub });
}

async function handleSubscriptionDeleted(
  sub: Stripe.Subscription,
  _ctx: StripeHandlerContext,
): Promise<void> {
  await markSubscriptionCanceledFromStripe(sub.id);
}

/**
 * Refund handler. Reverses the in-game cash grant via
 * applyBalanceChange with `allowNegative=true` — the user may have
 * spent the cash, and the right behavior is "balance goes negative;
 * holdings stay" (matches every real trading product). Marks the
 * Purchase REFUNDED / PARTIAL_REFUND. Revokes the cosmetic only on a
 * full refund.
 */
async function handleChargeRefunded(
  charge: Stripe.Charge,
  ctx: StripeHandlerContext,
): Promise<void> {
  const paymentIntentId =
    typeof charge.payment_intent === 'string'
      ? charge.payment_intent
      : (charge.payment_intent?.id ?? null);
  if (!paymentIntentId) {
    ctx.log.debug({ chargeId: charge.id }, '[stripe-webhook] refund without payment_intent');
    return;
  }

  const purchase = await prisma.purchase.findUnique({
    where: { stripePaymentIntentId: paymentIntentId },
  });
  if (!purchase) {
    // Could be a subscription invoice refund — those don't have a
    // Purchase row in our schema. Logged at debug, not warn.
    ctx.log.debug(
      { chargeId: charge.id, paymentIntentId },
      '[stripe-webhook] refund did not match a Purchase row',
    );
    return;
  }

  const isFullRefund = charge.amount_refunded >= charge.amount;

  await prisma.$transaction(async (tx) => {
    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        status: isFullRefund ? 'REFUNDED' : 'PARTIAL_REFUND',
        refundedAt: new Date(),
        refundedAmountCents: charge.amount_refunded,
        refundReason: charge.refunds?.data?.[0]?.reason ?? null,
      },
    });

    if (purchase.cashGrantedCents && isFullRefund) {
      await applyBalanceChange(
        {
          userId: purchase.userId,
          amountCents: -purchase.cashGrantedCents,
          reason: 'REFUND',
          externalRef: `refund:${charge.id}`,
          metadata: { purchaseId: purchase.id, chargeId: charge.id },
          allowNegative: true,
        },
        tx,
      );
    }

    if (isFullRefund && purchase.cosmeticGranted) {
      await revokeCosmetic(purchase.userId, purchase.cosmeticGranted, tx);
    }
  });

  await sendRefundConfirmationEmail(
    purchase.userId,
    {
      amountRefundedCents: charge.amount_refunded,
      cashReversedCents: isFullRefund ? purchase.cashGrantedCents : null,
      isFullRefund,
    },
    ctx.log,
  );
}
