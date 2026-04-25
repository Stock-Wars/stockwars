import { DAILY_STREAK_REWARDS_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlreadyClaimedError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { claimDailyBonus } from '../streak.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const TEST_USER_PREFIX = 'test_streak_';

async function makeUser(opts: { lastClaim?: Date | null; streakDays?: number } = {}) {
  return prisma.user.create({
    data: {
      username: `${TEST_USER_PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: 0n,
      lastDailyClaimAt: opts.lastClaim ?? null,
      streakDays: opts.streakDays ?? 0,
    },
  });
}

async function cleanup() {
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_USER_PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

const HOUR = 60 * 60 * 1000;

describe('claimDailyBonus', () => {
  it('first claim awards day 1 reward and sets streak to 1', async () => {
    const user = await makeUser();
    const result = await claimDailyBonus(user.id);
    expect(result.amountCents).toBe(DAILY_STREAK_REWARDS_CENTS[0]);
    expect(result.streakDays).toBe(1);
    expect(result.newBalanceCents).toBe(DAILY_STREAK_REWARDS_CENTS[0]);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.streakDays).toBe(1);
    expect(fresh?.lastDailyClaimAt).toBeInstanceOf(Date);

    const milestones = fresh?.engagementMilestones as Record<string, string>;
    expect(milestones.first_daily_claim).toBeTruthy();
  });

  it('rejects a second claim within 24h window', async () => {
    const user = await makeUser({ lastClaim: new Date(Date.now() - 1 * HOUR), streakDays: 3 });
    await expect(claimDailyBonus(user.id)).rejects.toBeInstanceOf(AlreadyClaimedError);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.streakDays).toBe(3);
  });

  it('increments streak when claimed in the 24-48h window', async () => {
    const user = await makeUser({ lastClaim: new Date(Date.now() - 30 * HOUR), streakDays: 2 });
    const result = await claimDailyBonus(user.id);
    expect(result.streakDays).toBe(3);
    expect(result.amountCents).toBe(DAILY_STREAK_REWARDS_CENTS[2]);
  });

  it('caps streak at 7 and unlocks cosmetic on day 7', async () => {
    const user = await makeUser({ lastClaim: new Date(Date.now() - 30 * HOUR), streakDays: 6 });
    const result = await claimDailyBonus(user.id);
    expect(result.streakDays).toBe(7);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cosmeticUnlockedAt).toBeInstanceOf(Date);

    // Going beyond day 7 stays at 7.
    await prisma.user.update({
      where: { id: user.id },
      data: { lastDailyClaimAt: new Date(Date.now() - 30 * HOUR), streakDays: 7 },
    });
    const next = await claimDailyBonus(user.id);
    expect(next.streakDays).toBe(7);
  });

  it('resets streak to 1 if last claim was > 48h ago', async () => {
    const user = await makeUser({ lastClaim: new Date(Date.now() - 72 * HOUR), streakDays: 5 });
    const result = await claimDailyBonus(user.id);
    expect(result.streakDays).toBe(1);
    expect(result.amountCents).toBe(DAILY_STREAK_REWARDS_CENTS[0]);
  });

  it('only one of two concurrent claims succeeds', async () => {
    const user = await makeUser();
    const [a, b] = await Promise.allSettled([claimDailyBonus(user.id), claimDailyBonus(user.id)]);
    const fulfilled = [a, b].filter((r) => r.status === 'fulfilled');
    const rejected = [a, b].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const txs = await prisma.transaction.count({
      where: { userId: user.id, reason: 'DAILY_BONUS' },
    });
    expect(txs).toBe(1);
  });
});
