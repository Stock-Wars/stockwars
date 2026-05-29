import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlreadySubscribedError, StripePriceNotConfiguredError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { setStripeClientForTesting } from '../../lib/stripe.js';
import { createPackCheckoutSession, createVipCheckoutSession } from '../checkout.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const TEST_PREFIX = 'test_checkout_';

type CreatedCustomer = {
  id: string;
  email: string | null;
  name: string;
  metadata: Record<string, string>;
};
type CreatedSession = {
  id: string;
  url: string;
  customer: string;
  mode: string;
  metadata: Record<string, string>;
  line_items: { price: string; quantity: number }[];
};

function makeStripeStub(): {
  stripe: Stripe;
  customers: CreatedCustomer[];
  sessions: CreatedSession[];
} {
  const customers: CreatedCustomer[] = [];
  const sessions: CreatedSession[] = [];
  const stripe = {
    customers: {
      async create(params: Stripe.CustomerCreateParams) {
        const created: CreatedCustomer = {
          id: `cus_${uniqueSuffix().slice(0, 14)}`,
          email: params.email ?? null,
          name: params.name ?? '',
          metadata: (params.metadata as Record<string, string>) ?? {},
        };
        customers.push(created);
        return created as unknown as Stripe.Customer;
      },
    },
    checkout: {
      sessions: {
        async create(params: Stripe.Checkout.SessionCreateParams) {
          const created: CreatedSession = {
            id: `cs_test_${uniqueSuffix().slice(0, 14)}`,
            url: 'https://checkout.stripe.com/c/pay/test',
            customer: typeof params.customer === 'string' ? params.customer : '',
            mode: params.mode ?? 'payment',
            metadata: (params.metadata as Record<string, string>) ?? {},
            line_items: (params.line_items ?? []).map((li) => ({
              price: typeof li.price === 'string' ? li.price : '',
              quantity: li.quantity ?? 1,
            })),
          };
          sessions.push(created);
          return created as unknown as Stripe.Checkout.Session;
        },
      },
    },
  } as unknown as Stripe;
  return { stripe, customers, sessions };
}

async function makeUser(opts: { withCustomer?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30),
      email: `${TEST_PREFIX}${uniqueSuffix()}@example.test`,
      referralCode: uniqueReferralCode(),
      stripeCustomerId: opts.withCustomer ? `cus_existing_${uniqueSuffix().slice(0, 8)}` : null,
    },
  });
}

async function cleanup() {
  await prisma.purchase.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.subscription.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_PREFIX } } });
}

const ORIGINAL_ENV = { ...process.env };

beforeAll(cleanup);
beforeEach(() => {
  // Clear ALL Stripe price slots first — the real .env may have them
  // populated from the create-stripe-products script, and tests like
  // "missing price" depend on a deterministic empty state. Each test
  // then opts in to the slots it needs below.
  for (const slot of [
    'STRIPE_PRICE_VIP_MONTHLY',
    'STRIPE_PRICE_VIP_YEARLY',
    'STRIPE_PRICE_PACK_099',
    'STRIPE_PRICE_PACK_199',
    'STRIPE_PRICE_PACK_499',
    'STRIPE_PRICE_PACK_999',
    'STRIPE_PRICE_PACK_1999',
    'STRIPE_PRICE_PACK_4999',
    'STRIPE_PRICE_PACK_9999',
  ]) {
    delete process.env[slot];
  }
  // Backfill the price ids the service reads — without these the service
  // throws StripePriceNotConfiguredError before the stub is exercised.
  process.env.STRIPE_PRICE_VIP_MONTHLY = 'price_vip_monthly';
  process.env.STRIPE_PRICE_VIP_YEARLY = 'price_vip_yearly';
  process.env.STRIPE_PRICE_PACK_099 = 'price_pack_099';
  process.env.STRIPE_PRICE_PACK_499 = 'price_pack_499';
  process.env.STRIPE_PRICE_PACK_9999 = 'price_pack_9999';
});
afterEach(async () => {
  setStripeClientForTesting(null);
  process.env = { ...ORIGINAL_ENV };
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('createVipCheckoutSession', () => {
  it('creates a Stripe customer + subscription session and returns the url', async () => {
    const { stripe, customers, sessions } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser();

    const result = await createVipCheckoutSession({ user, plan: 'monthly' });

    expect(result.url).toContain('checkout.stripe.com');
    expect(customers).toHaveLength(1);
    expect(customers[0]?.metadata.stockwarsUserId).toBe(user.id);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.mode).toBe('subscription');
    expect(sessions[0]?.line_items[0]?.price).toBe('price_vip_monthly');
    expect(sessions[0]?.metadata).toMatchObject({ userId: user.id, plan: 'VIP_MONTHLY' });

    const refreshed = await prisma.user.findUnique({ where: { id: user.id } });
    expect(refreshed?.stripeCustomerId).toBe(customers[0]?.id);
  });

  it('reuses an existing stripeCustomerId without creating a duplicate', async () => {
    const { stripe, customers } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser({ withCustomer: true });

    await createVipCheckoutSession({ user, plan: 'yearly' });
    expect(customers).toHaveLength(0);

    const refreshed = await prisma.user.findUnique({ where: { id: user.id } });
    expect(refreshed?.stripeCustomerId).toBe(user.stripeCustomerId);
  });

  it('throws AlreadySubscribedError when user has an ACTIVE sub', async () => {
    const { stripe } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser();
    await prisma.subscription.create({
      data: {
        userId: user.id,
        stripeSubscriptionId: `sub_${uniqueSuffix().slice(0, 14)}`,
        stripeCustomerId: `cus_${uniqueSuffix().slice(0, 14)}`,
        status: 'ACTIVE',
        plan: 'VIP_MONTHLY',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    await expect(createVipCheckoutSession({ user, plan: 'monthly' })).rejects.toBeInstanceOf(
      AlreadySubscribedError,
    );
  });

  it('throws StripePriceNotConfiguredError when the price env var is missing', async () => {
    const { stripe } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser();
    // biome-ignore lint/performance/noDelete: must actually unset the env var; assigning undefined would set the string "undefined"
    delete process.env.STRIPE_PRICE_VIP_MONTHLY;
    await expect(createVipCheckoutSession({ user, plan: 'monthly' })).rejects.toBeInstanceOf(
      StripePriceNotConfiguredError,
    );
  });
});

describe('createPackCheckoutSession', () => {
  it('creates a payment-mode session for the requested tier', async () => {
    const { stripe, sessions } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser();

    const result = await createPackCheckoutSession({ user, tier: 'PACK_499' });

    expect(result.url).toContain('checkout.stripe.com');
    expect(sessions[0]?.mode).toBe('payment');
    expect(sessions[0]?.line_items[0]?.price).toBe('price_pack_499');
    expect(sessions[0]?.metadata.userId).toBe(user.id);
    expect(sessions[0]?.metadata.packTier).toBe('PACK_499');
  });

  it('throws StripePriceNotConfiguredError for tier with no env mapping', async () => {
    const { stripe } = makeStripeStub();
    setStripeClientForTesting(stripe);
    const user = await makeUser();
    // PACK_199 was intentionally not set in beforeEach.
    await expect(createPackCheckoutSession({ user, tier: 'PACK_199' })).rejects.toBeInstanceOf(
      StripePriceNotConfiguredError,
    );
  });
});
