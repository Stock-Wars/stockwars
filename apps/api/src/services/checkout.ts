import { CURRENCY_PACK_REWARDS, type CurrencyPackTier } from '@stockwars/config';
import type { Prisma, User } from '@stockwars/db';
import type { FastifyBaseLogger } from 'fastify';
import type Stripe from 'stripe';
import { env } from '../config.js';
import {
  AlreadySubscribedError,
  StripeNotConfiguredError,
  StripePriceNotConfiguredError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { getStripe } from '../lib/stripe.js';
import { applyBalanceChange } from './balance.js';
import { grantCosmetic } from './cosmetics.js';

/**
 * Price ids are read live from process.env at call time rather than
 * from the Zod-frozen `env` snapshot. Two reasons: the snapshot is
 * captured at module import (so a missing id at boot becomes a
 * permanent miss until the process restarts, even if you set the env
 * var after-the-fact), and tests mutate process.env to verify the
 * "missing id" branches without rebuilding the API. Validation
 * already happened at the Zod level (z.string().optional()), so this
 * is just the lookup.
 */
function priceEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length > 0 ? value : undefined;
}

/**
 * Phase 7: Stripe Checkout Session creators.
 *
 * Both flows share a Customer object — we lazy-create one and persist
 * the id on User.stripeCustomerId. Persisting matters for two reasons:
 *  1. Subscription cancel / resume calls need to look the sub up by
 *     local user, then talk to Stripe — having the customer id locally
 *     lets us scope queries and detect orphaned local rows.
 *  2. Refunds arrive as `charge.refunded` webhooks; the charge has the
 *     customer id, and we use it to find the Purchase row to reverse.
 */

export type VipPlan = 'monthly' | 'yearly';

function priceIdForVip(plan: VipPlan): string {
  const envVar = plan === 'monthly' ? 'STRIPE_PRICE_VIP_MONTHLY' : 'STRIPE_PRICE_VIP_YEARLY';
  const id = priceEnv(envVar);
  if (!id) throw new StripePriceNotConfiguredError(envVar);
  return id;
}

function priceIdForPack(tier: CurrencyPackTier): string {
  const envVar = `STRIPE_PRICE_${tier}`;
  const id = priceEnv(envVar);
  if (!id) throw new StripePriceNotConfiguredError(envVar);
  return id;
}

/**
 * Returns (and persists) the user's Stripe Customer id. New customers
 * get the user's email + a `stockwarsUserId` metadata field so a
 * Stripe-side investigation can resolve back to our user without us
 * having to expose the cuid in any url.
 */
export async function ensureStripeCustomer(
  user: Pick<User, 'id' | 'email' | 'username' | 'stripeCustomerId'>,
  stripe: Stripe,
): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe.customers.create({
    email: user.email ?? undefined,
    name: user.username,
    metadata: { stockwarsUserId: user.id },
  });
  await prisma.user.update({
    where: { id: user.id },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

function appBaseUrl(): string {
  return env.APP_URL.replace(/\/$/, '');
}

export type CreateVipCheckoutInput = {
  user: Pick<User, 'id' | 'email' | 'username' | 'stripeCustomerId'>;
  plan: VipPlan;
};

export type CreateVipCheckoutResult = {
  url: string;
  sessionId: string;
};

export async function createVipCheckoutSession(
  input: CreateVipCheckoutInput,
): Promise<CreateVipCheckoutResult> {
  const stripe = getStripe();
  if (!stripe) throw new StripeNotConfiguredError();

  // 409 if the user already has an active sub. Don't allow stacked
  // subscriptions — Stripe will happily create a second one and we'd
  // be double-billing.
  const existing = await prisma.subscription.findUnique({
    where: { userId: input.user.id },
  });
  if (existing && (existing.status === 'ACTIVE' || existing.status === 'PAST_DUE')) {
    throw new AlreadySubscribedError(existing.stripeSubscriptionId);
  }

  const priceId = priceIdForVip(input.plan);
  const customerId = await ensureStripeCustomer(input.user, stripe);
  const planEnum = input.plan === 'monthly' ? 'VIP_MONTHLY' : 'VIP_YEARLY';

  // Intro-discount coupon: when `STRIPE_COUPON_VIP_INTRO_MONTHLY` is
  // configured AND the user picked the monthly plan, attach the
  // coupon at checkout so the first N invoices price at the intro
  // rate before Stripe auto-rolls them onto the steady-state price.
  // Configure the coupon Stripe-side with `duration: 'repeating'` and
  // `duration_in_months: VIP_INTRO_MONTHS` so the rollover happens
  // server-side without us tracking it. New users only — Stripe
  // doesn't natively distinguish, so the marketing copy says "for
  // your first N months"; if someone resubscribes the coupon still
  // attaches (intentional: re-engagement discount).
  const introCouponId =
    input.plan === 'monthly' ? priceEnv('STRIPE_COUPON_VIP_INTRO_MONTHLY') : undefined;

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'subscription',
    line_items: [{ price: priceId, quantity: 1 }],
    // {CHECKOUT_SESSION_ID} is a Stripe template variable substituted at
    // redirect time. The frontend reads it back to look up which session
    // this success belongs to (so the confirmation modal can show the
    // exact pack / plan the user just bought).
    success_url: `${appBaseUrl()}/settings/billing?success=true&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appBaseUrl()}/settings/billing?canceled=true`,
    client_reference_id: input.user.id,
    // The webhook reads these to attribute the resulting subscription
    // back to our user — the customer id is also enough, but metadata
    // makes the audit trail unambiguous.
    metadata: { userId: input.user.id, plan: planEnum },
    subscription_data: {
      metadata: { userId: input.user.id, plan: planEnum },
    },
    ...(introCouponId ? { discounts: [{ coupon: introCouponId }] } : {}),
  });

  if (!session.url) {
    throw new Error('Stripe returned a session without a redirect URL');
  }
  return { url: session.url, sessionId: session.id };
}

/**
 * Native-SDK bootstrap for the VIP subscription PaymentSheet flow on
 * mobile. Returns the four secrets `@stripe/stripe-react-native`'s
 * `initPaymentSheet` needs:
 *   - customer       → stable Stripe Customer id
 *   - ephemeralKey   → short-lived key the mobile SDK uses to talk to
 *                       Stripe directly on the customer's behalf
 *   - paymentIntent  → client_secret of the first invoice's payment
 *                       intent. Confirming it completes the
 *                       subscription's first charge.
 *   - subscriptionId → so we can reconcile post-confirm
 *
 * The subscription is created with `payment_behavior: 'default_incomplete'`
 * so Stripe doesn't auto-confirm — the mobile SDK confirms after the
 * user authorizes via PaymentSheet. The existing webhook handler then
 * upserts the local Subscription row exactly like the Checkout flow.
 */
export async function createVipPaymentSheetIntent(input: CreateVipCheckoutInput): Promise<{
  customer: string;
  ephemeralKey: string;
  paymentIntent: string;
  subscriptionId: string;
}> {
  const stripe = getStripe();
  if (!stripe) throw new StripeNotConfiguredError();

  const existing = await prisma.subscription.findUnique({
    where: { userId: input.user.id },
  });
  if (existing && (existing.status === 'ACTIVE' || existing.status === 'PAST_DUE')) {
    throw new AlreadySubscribedError(existing.stripeSubscriptionId);
  }

  const priceId = priceIdForVip(input.plan);
  const customerId = await ensureStripeCustomer(input.user, stripe);
  const planEnum = input.plan === 'monthly' ? 'VIP_MONTHLY' : 'VIP_YEARLY';
  const introCouponId =
    input.plan === 'monthly' ? priceEnv('STRIPE_COUPON_VIP_INTRO_MONTHLY') : undefined;

  const ephemeralKey = await stripe.ephemeralKeys.create(
    { customer: customerId },
    { apiVersion: '2024-06-20' },
  );

  const subscription = await stripe.subscriptions.create({
    customer: customerId,
    items: [{ price: priceId }],
    payment_behavior: 'default_incomplete',
    payment_settings: { save_default_payment_method: 'on_subscription' },
    expand: ['latest_invoice.payment_intent'],
    metadata: { userId: input.user.id, plan: planEnum },
    ...(introCouponId ? { coupon: introCouponId } : {}),
  });

  const latestInvoice = subscription.latest_invoice;
  if (typeof latestInvoice === 'string' || !latestInvoice) {
    throw new Error('Stripe did not return an expanded latest_invoice');
  }
  const pi = latestInvoice.payment_intent;
  if (typeof pi === 'string' || !pi || !pi.client_secret) {
    throw new Error('Stripe did not return a payment_intent on latest_invoice');
  }

  return {
    customer: customerId,
    ephemeralKey: ephemeralKey.secret ?? '',
    paymentIntent: pi.client_secret,
    subscriptionId: subscription.id,
  };
}

/**
 * Native-SDK bootstrap for the currency-pack PaymentSheet flow.
 * Creates a one-shot PaymentIntent (NOT a Checkout Session) attached
 * to the user's Customer. The mobile SDK takes the client_secret +
 * ephemeralKey and presents Apple Pay / Google Pay / card entry; on
 * success the existing `payment_intent.succeeded` webhook writes the
 * Purchase row and grants the cash.
 */
export async function createPackPaymentSheetIntent(input: CreatePackCheckoutInput): Promise<{
  customer: string;
  ephemeralKey: string;
  paymentIntent: string;
  paymentIntentId: string;
  amountCents: number;
}> {
  const stripe = getStripe();
  if (!stripe) throw new StripeNotConfiguredError();
  const reward = CURRENCY_PACK_REWARDS[input.tier];

  // We still validate that a STRIPE_PRICE_<tier> is configured even
  // though the native flow doesn't use the Price object directly —
  // mirrors the Checkout path's preflight so missing config fails
  // here with the same 503 code instead of leaking through to a
  // half-broken purchase.
  priceIdForPack(input.tier);

  const customerId = await ensureStripeCustomer(input.user, stripe);
  const ephemeralKey = await stripe.ephemeralKeys.create(
    { customer: customerId },
    { apiVersion: '2024-06-20' },
  );

  const paymentIntent = await stripe.paymentIntents.create({
    customer: customerId,
    amount: reward.priceCents,
    currency: 'usd',
    automatic_payment_methods: { enabled: true },
    metadata: {
      userId: input.user.id,
      packTier: input.tier,
      cashCents: reward.cashCents.toString(),
    },
  });
  if (!paymentIntent.client_secret) {
    throw new Error('Stripe returned a payment_intent without a client_secret');
  }

  return {
    customer: customerId,
    ephemeralKey: ephemeralKey.secret ?? '',
    paymentIntent: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
    amountCents: reward.priceCents,
  };
}

export type CreatePackCheckoutInput = {
  user: Pick<User, 'id' | 'email' | 'username' | 'stripeCustomerId'>;
  tier: CurrencyPackTier;
};

export type CreatePackCheckoutResult = {
  url: string;
  sessionId: string;
};

export async function createPackCheckoutSession(
  input: CreatePackCheckoutInput,
): Promise<CreatePackCheckoutResult> {
  const stripe = getStripe();
  if (!stripe) throw new StripeNotConfiguredError();
  const reward = CURRENCY_PACK_REWARDS[input.tier];

  const priceId = priceIdForPack(input.tier);
  const customerId = await ensureStripeCustomer(input.user, stripe);

  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    mode: 'payment',
    line_items: [{ price: priceId, quantity: 1 }],
    // {CHECKOUT_SESSION_ID} is a Stripe template variable substituted at
    // redirect time. The frontend reads it back to look up which session
    // this success belongs to (so the confirmation modal can show the
    // exact pack / plan the user just bought).
    success_url: `${appBaseUrl()}/settings/billing?success=true&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${appBaseUrl()}/settings/billing?canceled=true`,
    client_reference_id: input.user.id,
    metadata: {
      userId: input.user.id,
      packTier: input.tier,
      // cashCents echoes the table value as a string for human
      // readability in the Stripe dashboard. The webhook re-reads
      // CURRENCY_PACK_REWARDS to grant — never trust this back.
      cashCents: reward.cashCents.toString(),
    },
    payment_intent_data: {
      metadata: {
        userId: input.user.id,
        packTier: input.tier,
      },
    },
  });

  if (!session.url) {
    throw new Error('Stripe returned a session without a redirect URL');
  }
  return { url: session.url, sessionId: session.id };
}

/**
 * Idempotent pack-purchase fulfillment for the native
 * PaymentSheet flow. Writes the Purchase row + applies the cash
 * grant in a single transaction, keyed by `stripePaymentIntentId`
 * so duplicate calls (mobile retry, late webhook landing) collapse
 * to a single grant.
 *
 * Native PaymentSheet doesn't go through Checkout Sessions, so we
 * reuse the PaymentIntent id as the value for the required
 * `stripeCheckoutId` column. `pi_*` and `cs_*` ids are in disjoint
 * Stripe namespaces, so there's no collision with Checkout-mode
 * purchases.
 */
export async function fulfillPackPaymentIntent(input: {
  userId: string;
  paymentIntentId: string;
  amountCents: number;
  tier: CurrencyPackTier;
  log: FastifyBaseLogger;
}): Promise<{ ok: true; alreadyFulfilled: boolean; cashGrantedCents: string }> {
  const reward = CURRENCY_PACK_REWARDS[input.tier];
  let alreadyFulfilled = false;

  await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const existing = await tx.purchase.findUnique({
      where: { stripePaymentIntentId: input.paymentIntentId },
    });
    if (existing && existing.status === 'COMPLETED') {
      alreadyFulfilled = true;
      return;
    }

    const purchase = existing
      ? await tx.purchase.update({
          where: { id: existing.id },
          data: {
            status: 'COMPLETED',
            amountCents: input.amountCents,
            packTier: input.tier,
            cashGrantedCents: reward.cashCents,
            cosmeticGranted: reward.cosmetic ?? null,
          },
        })
      : await tx.purchase.create({
          data: {
            userId: input.userId,
            stripeCheckoutId: input.paymentIntentId,
            stripePaymentIntentId: input.paymentIntentId,
            amountCents: input.amountCents,
            status: 'COMPLETED',
            packTier: input.tier,
            cashGrantedCents: reward.cashCents,
            cosmeticGranted: reward.cosmetic ?? null,
          },
        });

    await applyBalanceChange(
      {
        userId: input.userId,
        amountCents: reward.cashCents,
        reason: 'STRIPE_PURCHASE',
        externalRef: `purchase:${purchase.id}`,
        metadata: { tier: input.tier, paymentIntentId: input.paymentIntentId },
      },
      tx,
    );

    if (reward.cosmetic) {
      await grantCosmetic(input.userId, reward.cosmetic, tx);
    }
  });

  input.log.info(
    {
      userId: input.userId,
      paymentIntentId: input.paymentIntentId,
      tier: input.tier,
      alreadyFulfilled,
    },
    '[native-confirm] pack purchase fulfilled',
  );

  return {
    ok: true,
    alreadyFulfilled,
    cashGrantedCents: reward.cashCents.toString(),
  };
}
