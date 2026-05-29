import {
  CURRENCY_PACK_REWARDS,
  CURRENCY_PACK_TIERS,
  type CurrencyPackTier,
} from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AlreadySubscribedError,
  StripeNotConfiguredError,
  StripePriceNotConfiguredError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { getStripe } from '../lib/stripe.js';
import { requireUser } from '../middleware/auth.js';
import { checkAndAwardPersistentTiers } from '../services/badges.js';
import {
  createPackCheckoutSession,
  createPackPaymentSheetIntent,
  createVipCheckoutSession,
  createVipPaymentSheetIntent,
  fulfillPackPaymentIntent,
} from '../services/checkout.js';
import {
  applyYearlyGrantIfNeeded,
  upsertSubscriptionFromStripe,
} from '../services/subscriptions.js';

const VipBody = z.object({ plan: z.enum(['monthly', 'yearly']) }).strict();

// Use the runtime tuple so a future tier added in config flows through
// without touching this Zod schema by hand.
const PackBody = z
  .object({
    tier: z.enum(CURRENCY_PACK_TIERS as unknown as [string, ...string[]]),
  })
  .strict();

/**
 * Phase 7: Stripe Checkout Session creators.
 *
 * Both endpoints return `{ url }` and the client redirects to Stripe's
 * hosted checkout page. Hosted checkout (vs embedded Elements) keeps
 * PCI scope at zero — no card data ever crosses our backend.
 */
export async function checkoutRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/checkout/vip', async (req, reply) => {
    const user = requireUser(req);
    const parsed = VipBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    try {
      const result = await createVipCheckoutSession({
        user,
        plan: parsed.data.plan,
      });
      return reply.send(result);
    } catch (err) {
      if (err instanceof AlreadySubscribedError) {
        return reply.code(409).send({ error: err.code, subscriptionId: err.subscriptionId });
      }
      if (err instanceof StripeNotConfiguredError) {
        return reply.code(503).send({ error: err.code });
      }
      if (err instanceof StripePriceNotConfiguredError) {
        return reply.code(503).send({ error: err.code, envVar: err.envVar });
      }
      throw err;
    }
  });

  /**
   * Native mobile (PaymentSheet) bootstrap endpoints. Same business
   * rules as the Checkout-Session creators above; the difference is
   * what gets returned — instead of a hosted-checkout URL, mobile
   * gets back the four secrets `@stripe/stripe-react-native`'s
   * `initPaymentSheet` needs: customer id, ephemeral key, the
   * PaymentIntent client secret, and (for subs) the subscription id.
   * Apple Pay / Google Pay come for free from the PaymentSheet — no
   * extra wiring needed on the server side.
   */
  app.post('/api/checkout/native/vip', async (req, reply) => {
    const user = requireUser(req);
    const parsed = VipBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    try {
      const result = await createVipPaymentSheetIntent({ user, plan: parsed.data.plan });
      return reply.send(result);
    } catch (err) {
      if (err instanceof AlreadySubscribedError) {
        return reply.code(409).send({ error: err.code, subscriptionId: err.subscriptionId });
      }
      if (err instanceof StripeNotConfiguredError) {
        return reply.code(503).send({ error: err.code });
      }
      if (err instanceof StripePriceNotConfiguredError) {
        return reply.code(503).send({ error: err.code, envVar: err.envVar });
      }
      throw err;
    }
  });

  app.post('/api/checkout/native/currency-pack', async (req, reply) => {
    const user = requireUser(req);
    const parsed = PackBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    try {
      const result = await createPackPaymentSheetIntent({
        user,
        tier: parsed.data.tier as (typeof CURRENCY_PACK_TIERS)[number],
      });
      return reply.send(result);
    } catch (err) {
      if (err instanceof StripeNotConfiguredError) {
        return reply.code(503).send({ error: err.code });
      }
      if (err instanceof StripePriceNotConfiguredError) {
        return reply.code(503).send({ error: err.code, envVar: err.envVar });
      }
      throw err;
    }
  });

  /**
   * Native PaymentSheet self-heal. Called by the mobile client
   * immediately after `presentPaymentSheet` resolves successfully.
   *
   * Stripe webhooks deliver `payment_intent.succeeded` for direct
   * PaymentIntents (the native flow doesn't go through Checkout
   * Sessions, so `checkout.session.completed` never fires). In
   * production the webhook listener handles it; in dev without
   * the Stripe CLI tunnel, the webhook never lands and the user's
   * cash never gets credited even though their card was charged.
   *
   * This endpoint bridges that gap: the client posts the
   * PaymentIntent (or Subscription) ID, the server retrieves the
   * Stripe object to verify it's actually paid, then writes the
   * canonical Purchase + balance-change atomically — exactly the
   * work the webhook would do, idempotent via the unique
   * `stripePaymentIntentId`. The eventual webhook landing is a
   * no-op.
   */
  app.post('/api/checkout/native/confirm', async (req, reply) => {
    const user = requireUser(req);
    const Schema = z
      .object({
        kind: z.enum(['pack', 'vip']),
        paymentIntentId: z.string().min(1).optional(),
        subscriptionId: z.string().min(1).optional(),
        tier: z.enum(CURRENCY_PACK_TIERS as unknown as [string, ...string[]]).optional(),
      })
      .strict();
    const parsed = Schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    const stripe = getStripe();
    if (!stripe) {
      return reply.code(503).send({ error: 'stripe_not_configured' });
    }
    try {
      if (parsed.data.kind === 'pack') {
        if (!parsed.data.paymentIntentId || !parsed.data.tier) {
          return reply.code(400).send({ error: 'missing_pi_or_tier' });
        }
        const pi = await stripe.paymentIntents.retrieve(parsed.data.paymentIntentId);
        if (pi.metadata?.userId !== user.id) {
          return reply.code(404).send({ error: 'not_found' });
        }
        if (pi.status !== 'succeeded') {
          return reply.code(409).send({ error: 'not_paid', status: pi.status });
        }
        const result = await fulfillPackPaymentIntent({
          userId: user.id,
          paymentIntentId: pi.id,
          amountCents: pi.amount,
          tier: parsed.data.tier as (typeof CURRENCY_PACK_TIERS)[number],
          log: req.log,
        });
        return reply.send(result);
      }
      // VIP: retrieve the subscription, upsert the local row, run the
      // yearly-grant CAS + tier check. Same work the
      // checkout.session.completed handler does for the subscription
      // mode, but driven from the client so it lands instantly even
      // without webhook delivery.
      if (!parsed.data.subscriptionId) {
        return reply.code(400).send({ error: 'missing_subscription_id' });
      }
      const sub = await stripe.subscriptions.retrieve(parsed.data.subscriptionId);
      if (sub.metadata?.userId !== user.id) {
        return reply.code(404).send({ error: 'not_found' });
      }
      await upsertSubscriptionFromStripe({ userId: user.id, stripeSubscription: sub });
      const isYearly = sub.items.data[0]?.price.recurring?.interval === 'year';
      if (isYearly) {
        await applyYearlyGrantIfNeeded(user.id, new Date(sub.current_period_start * 1000));
      }
      await checkAndAwardPersistentTiers(user.id).catch(() => {
        /* best-effort */
      });
      return reply.send({ ok: true as const, plan: isYearly ? 'VIP_YEARLY' : 'VIP_MONTHLY' });
    } catch (err) {
      req.log.warn({ err }, '[native-confirm] failed');
      return reply.code(500).send({ error: 'confirm_failed' });
    }
  });

  app.post('/api/checkout/currency-pack', async (req, reply) => {
    const user = requireUser(req);
    const parsed = PackBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.issues });
    }
    try {
      const result = await createPackCheckoutSession({
        user,
        // Cast is safe — Zod just validated against CURRENCY_PACK_TIERS.
        tier: parsed.data.tier as (typeof CURRENCY_PACK_TIERS)[number],
      });
      return reply.send(result);
    } catch (err) {
      if (err instanceof StripeNotConfiguredError) {
        return reply.code(503).send({ error: err.code });
      }
      if (err instanceof StripePriceNotConfiguredError) {
        return reply.code(503).send({ error: err.code, envVar: err.envVar });
      }
      throw err;
    }
  });

  /**
   * Phase 7 follow-on: result lookup for the post-checkout confirmation
   * modal. The client lands on `/settings/billing?session_id=cs_...`
   * after Stripe redirects, polls this endpoint until `kind` is no
   * longer `pending`, then renders the modal with the returned data.
   *
   * Three terminal kinds:
   *   - `pack`       → matched a Purchase row (currency pack purchase)
   *   - `vip`        → session.mode = subscription, sub is now ACTIVE
   *   - `unknown`    → session not for this user, or already failed
   *
   * Returns 200 with `{ kind: 'pending', ... }` while we wait for the
   * webhook to commit. The frontend polls — we deliberately don't
   * long-poll or stream because Stripe local CLI forwards events in
   * <1s typically.
   */
  app.get<{ Params: { sessionId: string } }>(
    '/api/checkout/session/:sessionId/result',
    async (req, reply) => {
      const user = requireUser(req);
      const { sessionId } = req.params;
      // Stripe session ids are alphanumeric + underscore. Reject obvious
      // garbage rather than letting Stripe complain.
      if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
        return reply.code(400).send({ error: 'invalid_session_id' });
      }

      // Pack-purchase path: local Purchase row exists once
      // checkout.session.completed has committed.
      const purchase = await prisma.purchase.findUnique({
        where: { stripeCheckoutId: sessionId },
      });
      if (purchase) {
        if (purchase.userId !== user.id) {
          return reply.code(404).send({ kind: 'unknown' });
        }
        if (purchase.status === 'COMPLETED' && purchase.packTier) {
          const reward = CURRENCY_PACK_REWARDS[purchase.packTier];
          return reply.send({
            kind: 'pack' as const,
            pack: {
              tier: purchase.packTier,
              label: reward.label,
              cashGrantedCents: (purchase.cashGrantedCents ?? reward.cashCents).toString(),
              bonusPct: reward.bonusPct,
              cosmeticGranted: purchase.cosmeticGranted ?? null,
              amountCents: purchase.amountCents,
            },
          });
        }
        if (purchase.status === 'PENDING') {
          return reply.send({ kind: 'pending' as const });
        }
        // FAILED / REFUNDED / PARTIAL_REFUND → not really a "success"
        return reply.code(200).send({ kind: 'unknown' as const });
      }

      // No local row yet — ask Stripe directly. The webhook may still
      // be in flight (especially in dev with `stripe listen` adding
      // forwarding latency, or in prod under queue lag). When the
      // session is `payment_status === 'paid'` we already know the
      // money landed; falling back to Stripe data lets us surface
      // the success modal immediately, and the webhook backfills the
      // Purchase / Subscription rows in the background.
      const stripe = getStripe();
      if (!stripe) return reply.send({ kind: 'pending' as const });
      try {
        const session = await stripe.checkout.sessions.retrieve(sessionId);
        if (session.metadata?.userId !== user.id) {
          return reply.code(404).send({ kind: 'unknown' as const });
        }
        const isPaid = session.payment_status === 'paid';

        if (session.mode === 'subscription') {
          // Local row first (preferred — has the canonical period end).
          const sub = await prisma.subscription.findUnique({
            where: { userId: user.id },
          });
          if (sub && sub.status === 'ACTIVE') {
            return reply.send({
              kind: 'vip' as const,
              vip: {
                plan: sub.plan,
                currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
              },
            });
          }
          // Webhook hasn't landed yet but Stripe says we paid — SELF-HEAL:
          // write the local Subscription mirror right now, apply the
          // yearly tenure grant idempotently, and trigger the badge
          // tier check. This is the same work the webhook would do —
          // we duplicate it here so a delayed/missing webhook can't
          // leave the user without their perks. Everything is idempotent
          // (upsert on userId, CAS on yearly grant, awardBadge dedupes
          // on unique(userId,tier)) so the webhook landing later is a
          // no-op.
          if (isPaid && typeof session.subscription === 'string') {
            const stripeSub = await stripe.subscriptions.retrieve(session.subscription);
            await upsertSubscriptionFromStripe({
              userId: user.id,
              stripeSubscription: stripeSub,
            });
            const isYearly = stripeSub.items.data[0]?.price.recurring?.interval === 'year';
            if (isYearly) {
              await applyYearlyGrantIfNeeded(
                user.id,
                new Date(stripeSub.current_period_start * 1000),
              );
            }
            await checkAndAwardPersistentTiers(user.id).catch(() => {
              /* badge work is best-effort */
            });
            return reply.send({
              kind: 'vip' as const,
              vip: {
                plan: isYearly ? ('VIP_YEARLY' as const) : ('VIP_MONTHLY' as const),
                currentPeriodEnd: new Date(stripeSub.current_period_end * 1000).toISOString(),
              },
            });
          }
          return reply.send({ kind: 'pending' as const });
        }

        if (session.mode === 'payment') {
          // Pack session whose Purchase row hasn't been written yet.
          // Use Stripe's session metadata + reward table to surface
          // success now; the webhook will commit cosmeticGranted +
          // cashGrantedCents idempotently when it lands.
          if (isPaid) {
            const tier = asPackTier(session.metadata?.packTier);
            if (tier) {
              const reward = CURRENCY_PACK_REWARDS[tier];
              return reply.send({
                kind: 'pack' as const,
                pack: {
                  tier,
                  label: reward.label,
                  cashGrantedCents: reward.cashCents.toString(),
                  bonusPct: reward.bonusPct,
                  cosmeticGranted: null,
                  amountCents: session.amount_total ?? reward.priceCents,
                },
              });
            }
          }
          return reply.send({ kind: 'pending' as const });
        }

        // setup / unknown mode → not a flow we support
        return reply.send({ kind: 'unknown' as const });
      } catch (err) {
        req.log.warn({ err, sessionId }, '[checkout-result] Stripe session lookup failed');
        return reply.send({ kind: 'pending' as const });
      }
    },
  );
}

/**
 * Mirror of the webhook's helper — keeps the route's pack-tier
 * coercion identical so we can't surface a success modal for a tier
 * the webhook would later reject.
 */
function asPackTier(value: unknown): CurrencyPackTier | null {
  return typeof value === 'string' && (CURRENCY_PACK_TIERS as readonly string[]).includes(value)
    ? (value as CurrencyPackTier)
    : null;
}
