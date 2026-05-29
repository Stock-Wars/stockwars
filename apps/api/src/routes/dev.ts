import {
  VIP_INTRO_PRICE_USD_MONTHLY,
  VIP_PRICE_USD_ANNUAL,
  VIP_PRICE_USD_MONTHLY,
} from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';
import { checkAndAwardPersistentTiers } from '../services/badges.js';
import { applyYearlyGrantIfNeeded } from '../services/subscriptions.js';

/**
 * Dev-only test endpoints. The whole module short-circuits to a no-op
 * registration outside `NODE_ENV !== 'production'`, so live deployments
 * never expose these routes — they don't exist on the wire.
 *
 * Today's surface:
 *
 *   - POST /api/dev/grant-vip      — fabricate an ACTIVE Subscription
 *                                     row + apply the yearly bonus
 *                                     (when applicable). Unblocks
 *                                     localhost VIP testing without
 *                                     needing `stripe listen` running.
 *   - POST /api/dev/revoke-vip     — flip the Subscription to CANCELED
 *                                     and clear `currentPeriodEnd` to
 *                                     the past, so `isVip()` returns
 *                                     false next request.
 *
 * Future additions: `/api/dev/age-account` and `/api/dev/reset-streak`
 * are listed in CLAUDE.md but not yet implemented; bolt them on here
 * as needed.
 */

export async function devRoutes(app: FastifyInstance): Promise<void> {
  // Defense-in-depth: even if a future server.ts wires this in
  // production by accident, the env guard at the top of every handler
  // returns 404 so the routes don't leak.
  if (env.NODE_ENV === 'production') return;

  const GrantVipBody = z
    .object({ plan: z.enum(['monthly', 'yearly']).default('monthly') })
    .strict();

  app.post('/api/dev/grant-vip', async (req, reply) => {
    if (env.NODE_ENV === 'production') return reply.code(404).send({ error: 'not_found' });
    const user = requireUser(req);
    const parsed = GrantVipBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    const isYearly = parsed.data.plan === 'yearly';
    const now = new Date();
    const periodEnd = new Date(now.getTime() + (isYearly ? 365 : 30) * 24 * 60 * 60 * 1000);

    // Upsert a fake Subscription mirror. Stripe ids get a `dev_`
    // prefix so the webhook handlers (which key off real Stripe ids)
    // never collide with this row, AND so admin queries can identify
    // dev-granted subs at a glance.
    const fakeSubId = `dev_sub_${user.id.slice(0, 12)}`;
    const fakeCustomerId = `dev_cus_${user.id.slice(0, 12)}`;
    await prisma.subscription.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        stripeSubscriptionId: fakeSubId,
        stripeCustomerId: fakeCustomerId,
        status: 'ACTIVE',
        plan: isYearly ? 'VIP_YEARLY' : 'VIP_MONTHLY',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      },
      update: {
        status: 'ACTIVE',
        plan: isYearly ? 'VIP_YEARLY' : 'VIP_MONTHLY',
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      },
    });

    // Yearly: idempotently apply the +365 days the same way the
    // webhook would. Re-runs in the same period are no-ops thanks to
    // the CAS on lastYearlyGrantPeriodStart.
    if (isYearly) {
      await applyYearlyGrantIfNeeded(user.id, now);
    }

    // Write a Purchase row so the dev-granted sub also shows up in
    // /api/purchases/me's primary list (independent of the synthetic
    // row that's injected from the Subscription table). The
    // synthesizer occasionally races a freshly-granted sub; a real
    // Purchase row makes the history reliable. Upsert keyed on
    // externalRef so re-grants don't duplicate.
    // Dev grant always quotes intro-month pricing for monthly so the
    // history row reads cleanly; production purchases pull the real
    // invoiced amount from the Stripe webhook.
    const amountUsd = isYearly ? VIP_PRICE_USD_ANNUAL : VIP_INTRO_PRICE_USD_MONTHLY;
    const fakeCheckoutId = `dev_vip_${isYearly ? 'yearly' : 'monthly'}_${user.id}_${now.toISOString().slice(0, 10)}`;
    await prisma.purchase.upsert({
      where: { stripeCheckoutId: fakeCheckoutId },
      create: {
        userId: user.id,
        stripeCheckoutId: fakeCheckoutId,
        amountCents: Math.round(amountUsd * 100),
        currency: 'usd',
        status: 'COMPLETED',
        cosmeticGranted: isYearly ? 'vip_yearly' : 'vip_monthly',
      },
      update: {},
    });

    // Tier-check so Silver / Gold / Platinum light up in dev the same
    // way they would after a real Stripe webhook.
    await checkAndAwardPersistentTiers(user.id).catch(() => {
      /* best-effort */
    });

    return reply.send({ ok: true, plan: isYearly ? 'VIP_YEARLY' : 'VIP_MONTHLY' });
  });

  app.post('/api/dev/revoke-vip', async (req, reply) => {
    if (env.NODE_ENV === 'production') return reply.code(404).send({ error: 'not_found' });
    const user = requireUser(req);
    // Push the period end into the past so `isVip()` returns false on
    // the next request without needing a webhook event.
    await prisma.subscription.updateMany({
      where: { userId: user.id },
      data: {
        status: 'CANCELED',
        currentPeriodEnd: new Date(0),
        canceledAt: new Date(),
        cancelAtPeriodEnd: false,
      },
    });
    return reply.send({ ok: true });
  });
}
