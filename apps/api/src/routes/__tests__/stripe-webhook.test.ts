import { CURRENCY_PACK_REWARDS } from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { type ResendDriver, setResendDriverForTesting } from '../../lib/resend.js';
import { setStripeClientForTesting } from '../../lib/stripe.js';
import { buildApp } from '../../server.js';
import { uniqueReferralCode, uniqueSuffix } from '../../services/__tests__/_helpers.js';

const TEST_PREFIX = 'test_webhook_';

function silentResend(): ResendDriver {
  return {
    live: false,
    async addContact() {},
    async sendEmail() {},
  };
}

type ConstructEventResult = Stripe.Event | Error;

function makeStripeStub(opts: {
  constructResult: ConstructEventResult;
  retrieveSub?: Stripe.Subscription | null;
}): Stripe {
  return {
    webhooks: {
      constructEvent: () => {
        if (opts.constructResult instanceof Error) throw opts.constructResult;
        return opts.constructResult;
      },
    },
    subscriptions: {
      async retrieve(_id: string) {
        if (!opts.retrieveSub) throw new Error('subscription stub not configured');
        return opts.retrieveSub;
      },
    },
  } as unknown as Stripe;
}

async function makeUser() {
  return prisma.user.create({
    data: {
      username: `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30),
      email: `${TEST_PREFIX}${uniqueSuffix()}@example.test`,
      referralCode: uniqueReferralCode(),
    },
  });
}

async function cleanup() {
  await prisma.processedWebhookEvent.deleteMany({
    where: { stripeEventId: { startsWith: 'evt_test_' } },
  });
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.purchase.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.subscription.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_PREFIX } } });
}

const ORIGINAL_ENV = { ...process.env };
let app: FastifyInstance;

beforeAll(async () => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_route';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_route';
  await cleanup();
  app = await buildApp();
});
beforeEach(() => {
  setResendDriverForTesting(silentResend());
});
afterEach(async () => {
  setResendDriverForTesting(null);
  setStripeClientForTesting(null);
  await cleanup();
});
afterAll(async () => {
  process.env = { ...ORIGINAL_ENV };
  await app.close();
  await prisma.$disconnect();
});

function uniqueEventId(): string {
  return `evt_test_${uniqueSuffix().slice(0, 16)}`;
}

function buildPackCheckoutEvent(opts: {
  eventId: string;
  userId: string;
  tier: keyof typeof CURRENCY_PACK_REWARDS;
  paymentIntentId: string;
  sessionId?: string;
}): Stripe.Event {
  const reward = CURRENCY_PACK_REWARDS[opts.tier];
  const session: Stripe.Checkout.Session = {
    id: opts.sessionId ?? `cs_test_${uniqueSuffix().slice(0, 14)}`,
    mode: 'payment',
    payment_intent: opts.paymentIntentId,
    amount_total: reward.priceCents,
    metadata: { userId: opts.userId, packTier: opts.tier },
  } as unknown as Stripe.Checkout.Session;
  return {
    id: opts.eventId,
    type: 'checkout.session.completed',
    data: { object: session },
  } as unknown as Stripe.Event;
}

describe('POST /api/webhooks/stripe', () => {
  it('returns 400 when stripe-signature header is missing', async () => {
    setStripeClientForTesting(makeStripeStub({ constructResult: new Error('unused') }));
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: { 'content-type': 'application/json' },
      payload: { foo: 'bar' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'missing_signature' });
  });

  it('returns 400 when constructEvent throws (bad signature)', async () => {
    setStripeClientForTesting(makeStripeStub({ constructResult: new Error('bad signature') }));
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=deadbeef',
      },
      payload: { unused: true },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'invalid_signature' });
  });

  it('grants cash + creates Purchase + ledger row on checkout.session.completed', async () => {
    const user = await makeUser();
    const eventId = uniqueEventId();
    const piId = `pi_test_${uniqueSuffix().slice(0, 14)}`;
    const event = buildPackCheckoutEvent({
      eventId,
      userId: user.id,
      tier: 'PACK_499',
      paymentIntentId: piId,
    });
    setStripeClientForTesting(makeStripeStub({ constructResult: event }));

    const startingBalance =
      (await prisma.user.findUnique({ where: { id: user.id } }))?.cashBalance ?? 0n;

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=123,v1=any',
      },
      payload: JSON.stringify({ id: eventId }),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ received: true });

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(startingBalance + CURRENCY_PACK_REWARDS.PACK_499.cashCents);

    const purchases = await prisma.purchase.findMany({ where: { userId: user.id } });
    expect(purchases).toHaveLength(1);
    expect(purchases[0]?.status).toBe('COMPLETED');
    expect(purchases[0]?.packTier).toBe('PACK_499');
    expect(purchases[0]?.cashGrantedCents).toBe(CURRENCY_PACK_REWARDS.PACK_499.cashCents);

    const dedup = await prisma.processedWebhookEvent.findUnique({
      where: { stripeEventId: eventId },
    });
    expect(dedup).not.toBeNull();
  });

  it('idempotent on duplicate event id — second delivery does not double-grant', async () => {
    const user = await makeUser();
    const eventId = uniqueEventId();
    const piId = `pi_test_${uniqueSuffix().slice(0, 14)}`;
    const event = buildPackCheckoutEvent({
      eventId,
      userId: user.id,
      tier: 'PACK_199',
      paymentIntentId: piId,
    });
    setStripeClientForTesting(makeStripeStub({ constructResult: event }));

    const startingBalance =
      (await prisma.user.findUnique({ where: { id: user.id } }))?.cashBalance ?? 0n;

    const inject = () =>
      app.inject({
        method: 'POST',
        url: '/api/webhooks/stripe',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': 't=123,v1=any',
        },
        payload: JSON.stringify({ id: eventId }),
      });

    const first = await inject();
    expect(first.statusCode).toBe(200);
    const second = await inject();
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ received: true, duplicate: true });

    // Cash credited once, exactly.
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(startingBalance + CURRENCY_PACK_REWARDS.PACK_199.cashCents);
    const purchases = await prisma.purchase.findMany({ where: { userId: user.id } });
    expect(purchases).toHaveLength(1);
  });

  it('reverses balance + marks REFUNDED + allows negative balance on charge.refunded', async () => {
    const user = await makeUser();
    const piId = `pi_test_${uniqueSuffix().slice(0, 14)}`;
    const reward = CURRENCY_PACK_REWARDS.PACK_099;
    const startingBalance =
      (await prisma.user.findUnique({ where: { id: user.id } }))?.cashBalance ?? 0n;

    // 1. Apply the original purchase.
    const grantEvent = buildPackCheckoutEvent({
      eventId: uniqueEventId(),
      userId: user.id,
      tier: 'PACK_099',
      paymentIntentId: piId,
    });
    setStripeClientForTesting(makeStripeStub({ constructResult: grantEvent }));
    await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1,v1=x',
      },
      payload: JSON.stringify({ id: 'unused' }),
    });

    // Sanity: grant credited the in-game cash on top of the starting balance.
    const postGrant = (await prisma.user.findUnique({ where: { id: user.id } }))?.cashBalance ?? 0n;
    expect(postGrant).toBe(startingBalance + reward.cashCents);

    // 2. Drain the balance to zero so the refund forces it negative.
    await prisma.user.update({
      where: { id: user.id },
      data: { cashBalance: 0n },
    });

    // 3. Fire charge.refunded.
    const chargeId = `ch_test_${uniqueSuffix().slice(0, 14)}`;
    const refundEvent = {
      id: uniqueEventId(),
      type: 'charge.refunded',
      data: {
        object: {
          id: chargeId,
          payment_intent: piId,
          amount: reward.priceCents,
          amount_refunded: reward.priceCents,
          refunds: { data: [{ reason: 'requested_by_customer' }] },
        },
      },
    } as unknown as Stripe.Event;
    setStripeClientForTesting(makeStripeStub({ constructResult: refundEvent }));

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1,v1=x',
      },
      payload: JSON.stringify({ id: 'unused' }),
    });
    expect(res.statusCode).toBe(200);

    // Balance went negative by the cash-grant amount — the allowNegative
    // path is the canonical refund behavior (user spent it, balance
    // goes red, holdings stay).
    const post = await prisma.user.findUnique({ where: { id: user.id } });
    expect(post?.cashBalance).toBe(-reward.cashCents);

    const purchases = await prisma.purchase.findMany({ where: { userId: user.id } });
    expect(purchases[0]?.status).toBe('REFUNDED');
    expect(purchases[0]?.refundedAmountCents).toBe(reward.priceCents);
  });

  it('marks Subscription CANCELED on customer.subscription.deleted', async () => {
    const user = await makeUser();
    const subId = `sub_test_${uniqueSuffix().slice(0, 14)}`;
    await prisma.subscription.create({
      data: {
        userId: user.id,
        stripeSubscriptionId: subId,
        stripeCustomerId: 'cus_x',
        status: 'ACTIVE',
        plan: 'VIP_MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    const event = {
      id: uniqueEventId(),
      type: 'customer.subscription.deleted',
      data: { object: { id: subId } },
    } as unknown as Stripe.Event;
    setStripeClientForTesting(makeStripeStub({ constructResult: event }));

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1,v1=x',
      },
      payload: JSON.stringify({ id: 'unused' }),
    });
    expect(res.statusCode).toBe(200);

    const sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub?.status).toBe('CANCELED');
    expect(sub?.canceledAt).not.toBeNull();
  });
});
