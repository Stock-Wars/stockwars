import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import {
  STRIKE_3_BAN_UNTIL,
  countActiveStrikes,
  issueStrike,
  runStrikeExpiration,
} from '../strikes.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_p6strikes_';

async function makeUser(opts: { isAdmin?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      isAdmin: opts.isAdmin ?? false,
    },
  });
}

async function cleanup() {
  await prisma.userStrike.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.userStrike.deleteMany({
    where: { appliedBy: { username: { startsWith: PREFIX } } },
  });
  await prisma.modLog.deleteMany({
    where: { adminId: { startsWith: PREFIX } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('issueStrike', () => {
  it('Strike 1: warning, no ban, denorm increments', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    const result = await issueStrike({
      targetUserId: target.id,
      adminId: admin.id,
      reason: 'first warning',
    });
    expect(result.level).toBe(1);
    expect(result.user.isBanned).toBe(false);
    expect(result.user.activeBanUntil).toBeNull();
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(fresh.strikes).toBe(1);
    expect(fresh.activeBanUntil).toBeNull();
  });

  it('Strike 2: 7-day write ban, isBanned stays false', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await issueStrike({ targetUserId: target.id, adminId: admin.id, reason: 'first' });
    const result = await issueStrike({
      targetUserId: target.id,
      adminId: admin.id,
      reason: 'second',
    });
    expect(result.level).toBe(2);
    expect(result.user.isBanned).toBe(false);
    expect(result.user.activeBanUntil).not.toBeNull();
    // biome-ignore lint/style/noNonNullAssertion: asserted not-null on the line above
    const window = result.user.activeBanUntil!.getTime() - Date.now();
    // 7d ± a few seconds for clock drift.
    expect(window).toBeGreaterThan(6 * 24 * 60 * 60 * 1000);
    expect(window).toBeLessThan(8 * 24 * 60 * 60 * 1000);
  });

  it('Strike 3: permanent — isBanned + far-future activeBanUntil', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await issueStrike({ targetUserId: target.id, adminId: admin.id, reason: 'first' });
    await issueStrike({ targetUserId: target.id, adminId: admin.id, reason: 'second' });
    const result = await issueStrike({
      targetUserId: target.id,
      adminId: admin.id,
      reason: 'third',
    });
    expect(result.level).toBe(3);
    expect(result.user.isBanned).toBe(true);
    expect(result.user.activeBanUntil).toEqual(STRIKE_3_BAN_UNTIL);
  });

  it('caps level at 3 — a 4th strike is still recorded but stays Level 3', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    for (let i = 0; i < 4; i += 1) {
      await issueStrike({ targetUserId: target.id, adminId: admin.id, reason: `s${i}` });
    }
    const all = await prisma.userStrike.findMany({
      where: { userId: target.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(all.map((s) => s.level)).toEqual([1, 2, 3, 3]);
  });

  it('writes a ModLog entry for every strike', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await issueStrike({
      targetUserId: target.id,
      adminId: admin.id,
      reason: 'spam',
      evidence: 'comment_xyz',
    });
    const log = await prisma.modLog.findFirst({
      where: { action: 'issue_strike', targetId: target.id, adminId: admin.id },
    });
    expect(log).not.toBeNull();
    expect(log?.reason).toContain('level 1');
    expect(log?.reason).toContain('spam');
  });
});

describe('countActiveStrikes', () => {
  it('counts non-expired strikes; expired Level-1 falls out of the active window', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await issueStrike({ targetUserId: target.id, adminId: admin.id, reason: 'live' });
    // Plant an expired strike to confirm it's not counted.
    await prisma.userStrike.create({
      data: {
        userId: target.id,
        appliedById: admin.id,
        reason: 'old',
        level: 1,
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      },
    });
    const active = await countActiveStrikes(prisma, target.id);
    expect(active).toBe(1);
  });
});

describe('runStrikeExpiration', () => {
  it('clears Level-2 bans whose 7-day window passed; leaves Level-3 alone', async () => {
    const targetExpired = await makeUser();
    const targetPermanent = await makeUser();
    const admin = await makeUser({ isAdmin: true });

    // Plant a Level-2 ban whose window has already passed.
    await prisma.user.update({
      where: { id: targetExpired.id },
      data: { activeBanUntil: new Date(Date.now() - 60_000) },
    });
    await prisma.userStrike.create({
      data: {
        userId: targetExpired.id,
        appliedById: admin.id,
        reason: 'expired ban',
        level: 2,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    // Plant a Level-3 permanent ban — far-future activeBanUntil + isBanned=true.
    await prisma.user.update({
      where: { id: targetPermanent.id },
      data: { isBanned: true, activeBanUntil: STRIKE_3_BAN_UNTIL },
    });
    await prisma.userStrike.create({
      data: {
        userId: targetPermanent.id,
        appliedById: admin.id,
        reason: 'permanent',
        level: 3,
        expiresAt: null,
      },
    });

    const result = await runStrikeExpiration();
    expect(result.unbanned).toBeGreaterThanOrEqual(1);

    const expiredFresh = await prisma.user.findUniqueOrThrow({
      where: { id: targetExpired.id },
    });
    expect(expiredFresh.activeBanUntil).toBeNull();

    const permFresh = await prisma.user.findUniqueOrThrow({
      where: { id: targetPermanent.id },
    });
    // Level 3 stays banned + far-future activeBanUntil intact.
    expect(permFresh.isBanned).toBe(true);
    expect(permFresh.activeBanUntil).toEqual(STRIKE_3_BAN_UNTIL);
  });

  it('idempotent — running again finds nothing to do', async () => {
    const target = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    await prisma.user.update({
      where: { id: target.id },
      data: { activeBanUntil: new Date(Date.now() - 60_000) },
    });
    await prisma.userStrike.create({
      data: {
        userId: target.id,
        appliedById: admin.id,
        reason: 'expired',
        level: 2,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const r1 = await runStrikeExpiration();
    expect(r1.unbanned).toBeGreaterThanOrEqual(1);
    const r2 = await runStrikeExpiration();
    expect(r2.unbanned).toBe(0);
  });
});
