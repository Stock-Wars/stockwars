import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { isVip } from '../vip.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const TEST_PREFIX = 'test_vip_';

async function makeUser() {
  return prisma.user.create({
    data: {
      username: `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
    },
  });
}

async function makeSubscription(
  userId: string,
  opts: {
    status: 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'INCOMPLETE' | 'INCOMPLETE_EXPIRED' | 'UNPAID';
    endsInDays: number;
  },
) {
  await prisma.subscription.create({
    data: {
      userId,
      stripeSubscriptionId: `sub_${uniqueSuffix().slice(0, 14)}`,
      stripeCustomerId: `cus_${uniqueSuffix().slice(0, 14)}`,
      status: opts.status,
      plan: 'VIP_MONTHLY',
      currentPeriodStart: new Date(Date.now() - 24 * 60 * 60 * 1000),
      currentPeriodEnd: new Date(Date.now() + opts.endsInDays * 24 * 60 * 60 * 1000),
    },
  });
}

async function cleanup() {
  await prisma.subscription.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('isVip', () => {
  it('returns false when the user has no subscription row', async () => {
    const user = await makeUser();
    expect(await isVip(user.id)).toBe(false);
  });

  it('returns true for ACTIVE sub with future currentPeriodEnd', async () => {
    const user = await makeUser();
    await makeSubscription(user.id, { status: 'ACTIVE', endsInDays: 7 });
    expect(await isVip(user.id)).toBe(true);
  });

  it('returns false for PAST_DUE sub even with future end date', async () => {
    const user = await makeUser();
    await makeSubscription(user.id, { status: 'PAST_DUE', endsInDays: 7 });
    expect(await isVip(user.id)).toBe(false);
  });

  it('returns false for CANCELED sub regardless of end date', async () => {
    const user = await makeUser();
    await makeSubscription(user.id, { status: 'CANCELED', endsInDays: 7 });
    expect(await isVip(user.id)).toBe(false);
  });

  it('returns false for ACTIVE sub with currentPeriodEnd in the past (webhook lag guard)', async () => {
    const user = await makeUser();
    await makeSubscription(user.id, { status: 'ACTIVE', endsInDays: -1 });
    expect(await isVip(user.id)).toBe(false);
  });

  it('returns false for INCOMPLETE sub (checkout pending)', async () => {
    const user = await makeUser();
    await makeSubscription(user.id, { status: 'INCOMPLETE', endsInDays: 30 });
    expect(await isVip(user.id)).toBe(false);
  });
});
