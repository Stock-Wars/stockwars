import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import {
  BadgeNotEarnedError,
  NET_WORTH_THRESHOLDS,
  VIP_TENURE_DAYS,
  awardBadge,
  bumpPeakNetWorth,
  checkAndAwardPersistentTiers,
  effectiveBadge,
  recomputeMythic,
  setEquippedBadge,
} from '../badges.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_badges_';

async function makeUser(
  opts: { peak?: bigint; cumulativeVipDays?: number; balance?: bigint } = {},
) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? 0n,
      peakNetWorthCents: opts.peak ?? 0n,
      cumulativeVipDays: opts.cumulativeVipDays ?? 0,
    },
  });
}

async function activateVip(userId: string) {
  await prisma.subscription.create({
    data: {
      userId,
      stripeSubscriptionId: `sub_${uniqueSuffix().slice(0, 14)}`,
      stripeCustomerId: `cus_${uniqueSuffix().slice(0, 14)}`,
      status: 'ACTIVE',
      plan: 'VIP_MONTHLY',
      currentPeriodStart: new Date(Date.now() - 24 * 60 * 60 * 1000),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
}

async function recordPaidPurchase(userId: string) {
  return prisma.purchase.create({
    data: {
      userId,
      stripeCheckoutId: `cs_test_${uniqueSuffix().slice(0, 14)}`,
      amountCents: 999,
      status: 'COMPLETED',
      packTier: 'PACK_999',
      cashGrantedCents: 7_000_000n,
    },
  });
}

/**
 * Push the test user out of the leaderboard top-N by creating filler
 * users with HIGHER net worth. The new prestige logic uses weekly +
 * all-time leaderboard rank as anyOf paths, so a single-user test DB
 * accidentally qualifies the target via "top 25 weekly" or "top 3
 * all-time." These fillers stand in for "the rest of the user base."
 *
 * `count` of 30 covers Bronze (top 25), Gold (top 10), and Platinum
 * (top 3) in one shot.
 */
async function makeHigherRankedFillers(minNetWorthCents: bigint, count = 30) {
  for (let i = 0; i < count; i++) {
    await prisma.user.create({
      data: {
        username: `${PREFIX}filler_${i}_${uniqueSuffix()}`.slice(0, 30),
        referralCode: uniqueReferralCode(),
        // Cash balance directly drives "current net worth" since
        // these fillers have no holdings — bumping them above the
        // target is enough to outrank.
        cashBalance: minNetWorthCents + BigInt((i + 1) * 1_000_000),
      },
    });
  }
}

async function cleanup() {
  await prisma.notification.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.userBadge.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.purchase.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.subscription.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.holding.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('awardBadge', () => {
  it('creates a row and returns true on first award', async () => {
    const user = await makeUser();
    const result = await awardBadge(user.id, 'BRONZE', 'PAID');
    expect(result).toBe(true);
    const rows = await prisma.userBadge.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tier).toBe('BRONZE');
    expect(rows[0]?.earnedVia).toBe('PAID');
  });

  it('returns false on duplicate award (idempotent)', async () => {
    const user = await makeUser();
    expect(await awardBadge(user.id, 'BRONZE', 'PAID')).toBe(true);
    expect(await awardBadge(user.id, 'BRONZE', 'GRIND')).toBe(false);
    const rows = await prisma.userBadge.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    // earnedVia stays as the FIRST award's source — re-earn doesn't update.
    expect(rows[0]?.earnedVia).toBe('PAID');
  });
});

describe('checkAndAwardPersistentTiers (May 2026 hardened: required + anyOf)', () => {
  it('Bronze: net worth alone is NOT enough — needs an anyOf match too', async () => {
    // Outrank the test user with 30 fillers so the "top 25 weekly"
    // path doesn't accidentally satisfy the anyOf.
    await makeHigherRankedFillers(1_000_000_000n);
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.BRONZE });
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'BRONZE' } },
      }),
    ).toBeNull();
  });

  it('Bronze: paid purchase alone is NOT enough — needs the net-worth floor', async () => {
    const user = await makeUser();
    await recordPaidPurchase(user.id);
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'BRONZE' } },
      }),
    ).toBeNull();
  });

  it('Bronze: net worth + paid purchase awards via PAID path', async () => {
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.BRONZE });
    await recordPaidPurchase(user.id);
    await checkAndAwardPersistentTiers(user.id);
    const row = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: user.id, tier: 'BRONZE' } },
    });
    expect(row).not.toBeNull();
    expect(row?.earnedVia).toBe('PAID');
  });

  it('Silver: net worth alone is NOT enough', async () => {
    // Silver's anyOf paths are "active VIP" and "has a listed stock."
    // Neither is set on a bare makeUser, so no fillers needed.
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.SILVER });
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'SILVER' } },
      }),
    ).toBeNull();
  });

  it('Silver: net worth + active VIP awards via PAID path', async () => {
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.SILVER });
    await activateVip(user.id);
    await checkAndAwardPersistentTiers(user.id);
    const row = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: user.id, tier: 'SILVER' } },
    });
    expect(row?.earnedVia).toBe('PAID');
  });

  it('Gold: net worth alone is NOT enough', async () => {
    // Gold's anyOf includes "top 10 weekly" — fillers push the test
    // user out of contention for that path.
    await makeHigherRankedFillers(1_000_000_000n);
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.GOLD });
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'GOLD' } },
      }),
    ).toBeNull();
  });

  it('Gold: net worth + 90 days of VIP awards via PAID path', async () => {
    const user = await makeUser({
      peak: NET_WORTH_THRESHOLDS.GOLD,
      cumulativeVipDays: VIP_TENURE_DAYS.GOLD,
    });
    await activateVip(user.id);
    await checkAndAwardPersistentTiers(user.id);
    const row = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: user.id, tier: 'GOLD' } },
    });
    expect(row?.earnedVia).toBe('PAID');
  });

  it('Platinum: 365 days of VIP alone is NOT enough — needs $100M net worth', async () => {
    // No fillers needed — Platinum gates on net worth + (VIP days OR
    // whale OR top 3 all-time). With peak=0, the floor fails outright,
    // so the anyOf check is never reached.
    const user = await makeUser({ cumulativeVipDays: VIP_TENURE_DAYS.PLATINUM });
    await activateVip(user.id);
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'PLATINUM' } },
      }),
    ).toBeNull();
  });

  it('Platinum: $100M net worth + 365 days of VIP awards via PAID path', async () => {
    const user = await makeUser({
      peak: NET_WORTH_THRESHOLDS.PLATINUM,
      cumulativeVipDays: VIP_TENURE_DAYS.PLATINUM,
    });
    await activateVip(user.id);
    await checkAndAwardPersistentTiers(user.id);
    const row = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: user.id, tier: 'PLATINUM' } },
    });
    expect(row?.earnedVia).toBe('PAID');
  });

  it('persists Bronze across peak-net-worth dropping back below threshold', async () => {
    const user = await makeUser({ peak: NET_WORTH_THRESHOLDS.BRONZE });
    await recordPaidPurchase(user.id);
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'BRONZE' } },
      }),
    ).not.toBeNull();
    // Peak drops back. checkAndAwardPersistentTiers re-running is a
    // no-op for tiers already owned.
    await prisma.user.update({
      where: { id: user.id },
      data: { peakNetWorthCents: 0n },
    });
    await checkAndAwardPersistentTiers(user.id);
    expect(
      await prisma.userBadge.findUnique({
        where: { userId_tier: { userId: user.id, tier: 'BRONZE' } },
      }),
    ).not.toBeNull();
  });
});

describe('bumpPeakNetWorth', () => {
  it('updates peak when current net worth exceeds it', async () => {
    const user = await makeUser({ balance: 50_000_000n });
    const peak = await bumpPeakNetWorth(user.id);
    expect(peak).toBe(50_000_000n);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.peakNetWorthCents).toBe(50_000_000n);
  });

  it('does NOT decrease peak when current is below', async () => {
    const user = await makeUser({ balance: 50_000n, peak: 100_000_000n });
    await bumpPeakNetWorth(user.id);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.peakNetWorthCents).toBe(100_000_000n);
  });
});

describe('recomputeMythic', () => {
  it('grants Mythic to the current top trader', async () => {
    const a = await makeUser({ balance: 5_000_000_000n }); // $50M
    const b = await makeUser({ balance: 1_000_000_000n }); // $10M
    await recomputeMythic();
    const aBadge = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
    });
    const bBadge = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: b.id, tier: 'MYTHIC' } },
    });
    expect(aBadge?.revokedAt).toBeNull();
    expect(bBadge).toBeNull();
  });

  it('transfers Mythic when a new top trader emerges', async () => {
    const a = await makeUser({ balance: 1_000_000_000n });
    const b = await makeUser({ balance: 500_000_000n });
    await recomputeMythic();
    expect(
      (
        await prisma.userBadge.findUnique({
          where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
        })
      )?.revokedAt,
    ).toBeNull();

    // B becomes #1
    await prisma.user.update({
      where: { id: b.id },
      data: { cashBalance: 5_000_000_000n },
    });
    await recomputeMythic();

    const aBadge = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
    });
    const bBadge = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: b.id, tier: 'MYTHIC' } },
    });
    expect(aBadge?.revokedAt).not.toBeNull(); // revoked
    expect(bBadge?.revokedAt).toBeNull(); // active
  });

  it('no-ops when the holder is already #1', async () => {
    const a = await makeUser({ balance: 5_000_000_000n });
    await makeUser({ balance: 1_000_000_000n });
    await recomputeMythic();
    const before = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
    });
    expect(before).not.toBeNull();
    // biome-ignore lint/style/noNonNullAssertion: asserted not-null on the line above
    const beforeUpdated = before!.earnedAt.getTime();

    await recomputeMythic();
    const after = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
    });
    expect(after?.earnedAt.getTime()).toBe(beforeUpdated);
  });

  it('regaining Mythic clears revokedAt on the existing row (no duplicate)', async () => {
    const a = await makeUser({ balance: 1_000_000_000n });
    const b = await makeUser({ balance: 500_000_000n });
    await recomputeMythic();
    // B overtakes
    await prisma.user.update({ where: { id: b.id }, data: { cashBalance: 5_000_000_000n } });
    await recomputeMythic();
    expect(
      (
        await prisma.userBadge.findUnique({
          where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
        })
      )?.revokedAt,
    ).not.toBeNull();
    // A regains
    await prisma.user.update({
      where: { id: a.id },
      data: { cashBalance: 10_000_000_000n },
    });
    await recomputeMythic();

    const aRow = await prisma.userBadge.findUnique({
      where: { userId_tier: { userId: a.id, tier: 'MYTHIC' } },
    });
    expect(aRow?.revokedAt).toBeNull();
    // Single row per (user, MYTHIC) — re-earn doesn't insert a duplicate.
    const allA = await prisma.userBadge.findMany({
      where: { userId: a.id, tier: 'MYTHIC' },
    });
    expect(allA).toHaveLength(1);
  });
});

describe('effectiveBadge (pure)', () => {
  it('returns null when the user has no live tiers', () => {
    expect(effectiveBadge(null, [])).toBeNull();
    // Even if something is "equipped", an empty live list wins —
    // we don't render a tier the user no longer holds.
    expect(effectiveBadge('GOLD', [])).toBeNull();
  });

  it('returns the equipped tier when the user owns it', () => {
    expect(effectiveBadge('SILVER', ['BRONZE', 'SILVER', 'GOLD'])).toBe('SILVER');
  });

  it('falls back to the highest live tier when nothing equipped', () => {
    expect(effectiveBadge(null, ['BRONZE', 'SILVER', 'GOLD'])).toBe('GOLD');
    expect(effectiveBadge(null, ['MYTHIC', 'BRONZE'])).toBe('MYTHIC');
  });

  it('falls back when the equipped tier is no longer live (e.g. Mythic transferred)', () => {
    // User equipped MYTHIC, then lost it — fall through to next-best.
    expect(effectiveBadge('MYTHIC', ['BRONZE', 'GOLD'])).toBe('GOLD');
  });
});

describe('setEquippedBadge', () => {
  it('persists the equipped tier when the user owns it', async () => {
    const user = await makeUser();
    await awardBadge(user.id, 'BRONZE', 'PAID');
    const result = await setEquippedBadge(user.id, 'BRONZE');
    expect(result).toBe('BRONZE');
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.equippedBadge).toBe('BRONZE');
  });

  it('clears the equipped tier when null is passed', async () => {
    const user = await makeUser();
    await awardBadge(user.id, 'GOLD', 'GRIND');
    await setEquippedBadge(user.id, 'GOLD');
    await setEquippedBadge(user.id, null);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.equippedBadge).toBeNull();
  });

  it('throws BadgeNotEarnedError when equipping a tier the user does not own', async () => {
    const user = await makeUser();
    await expect(setEquippedBadge(user.id, 'PLATINUM')).rejects.toBeInstanceOf(BadgeNotEarnedError);
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.equippedBadge).toBeNull();
  });

  it('rejects equipping Mythic when revokedAt is set (former holder)', async () => {
    const user = await makeUser();
    await prisma.userBadge.create({
      data: {
        userId: user.id,
        tier: 'MYTHIC',
        earnedVia: 'GRIND',
        revokedAt: new Date(),
      },
    });
    await expect(setEquippedBadge(user.id, 'MYTHIC')).rejects.toBeInstanceOf(BadgeNotEarnedError);
  });

  it('allows equipping Mythic while it is currently held (revokedAt null)', async () => {
    const user = await makeUser();
    await awardBadge(user.id, 'MYTHIC', 'GRIND');
    const result = await setEquippedBadge(user.id, 'MYTHIC');
    expect(result).toBe('MYTHIC');
  });
});
