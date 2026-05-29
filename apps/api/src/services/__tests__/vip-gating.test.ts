import {
  MAX_STOCKS_PER_MONTH_FREE,
  MAX_STOCKS_PER_MONTH_VIP,
  STARTING_BALANCE_CENTS,
} from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  InvalidVipBrandingError,
  MonthlyLimitReachedError,
  VipRequiredError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { updateMyCosmetics } from '../cosmetics.js';
import { createStock, updateStockBranding } from '../stocks.js';
import { executeBuy } from '../trades.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_vipgate_';

async function makeUser(opts: { balance?: bigint } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS * 1000n,
    },
  });
}

async function makeVip(userId: string) {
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

function uniqueTicker(): string {
  return `T${uniqueSuffix()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)}`;
}

async function cleanup() {
  await prisma.priceHistory.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.trade.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.holding.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.stockTradeWindow.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.stock.deleteMany({ where: { creator: { username: { startsWith: PREFIX } } } });
  await prisma.subscription.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('VIP trading fee', () => {
  it('non-VIP pays the standard 3% fee on a buy', async () => {
    const creator = await makeUser();
    const stock = (
      await createStock({
        userId: creator.id,
        ticker: uniqueTicker(),
        displayName: 'fee test',
      })
    ).stock;
    const buyer = await makeUser({ balance: 10_000_00n });
    const result = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 100_00n, // $100 gross
    });
    // $100 gross → cash on curve = round_down(10000 * 10000 / 10300) = 9708,
    // fee = 100 - 9708/(10000) — recompute exactly: cash = floor(10000 * 10000 / 10300) = 9708.
    // fee = ceil(9708 * 300 / 10000) = ceil(291.24) = 292. Total = 9708 + 292 = 10000. ✓
    expect(result.trade.feeCents).toBe(292n);
  });

  it('VIP pays the 1% fee on a buy', async () => {
    const creator = await makeUser();
    const stock = (
      await createStock({
        userId: creator.id,
        ticker: uniqueTicker(),
        displayName: 'fee test vip',
      })
    ).stock;
    const buyer = await makeUser({ balance: 10_000_00n });
    await makeVip(buyer.id);
    const result = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 100_00n,
    });
    // VIP: cash = floor(10000 * 10000 / 10100) = 9900, fee = ceil(9900 * 100 / 10000) = 99.
    // Total = 9900 + 99 = 9999, leaves 1 cent residual (rounding), well under the 1c
    // "fees favor protocol" budget.
    expect(result.trade.feeCents).toBe(99n);
  });
});

describe('VIP stock creation cap', () => {
  it('non-VIP hits MonthlyLimitReachedError at the free cap', async () => {
    const user = await makeUser();
    // Bypass the 10-minute cooldown by clearing it after each create —
    // the test only wants to exercise the cap path.
    for (let i = 0; i < MAX_STOCKS_PER_MONTH_FREE; i++) {
      await createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        displayName: `m${i}`,
      });
      await prisma.stock.updateMany({
        where: { creatorId: user.id },
        data: { createdAt: new Date(Date.now() - 60 * 60 * 1000) },
      });
    }
    await expect(
      createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'over' }),
    ).rejects.toBeInstanceOf(MonthlyLimitReachedError);
  });

  it('VIP gets the higher cap (30/month)', async () => {
    expect(MAX_STOCKS_PER_MONTH_VIP).toBeGreaterThan(MAX_STOCKS_PER_MONTH_FREE);
    const user = await makeUser({ balance: STARTING_BALANCE_CENTS * 10000n });
    await makeVip(user.id);
    // Create one MORE than the free cap; non-VIP would have failed on
    // the (FREE+1)th. VIP should sail through.
    for (let i = 0; i <= MAX_STOCKS_PER_MONTH_FREE; i++) {
      const created = await createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        displayName: `vip${i}`,
      });
      // Every VIP-created stock is verified.
      expect(created.stock.isVerified).toBe(true);
      await prisma.stock.updateMany({
        where: { id: created.stock.id },
        data: { createdAt: new Date(Date.now() - 60 * 60 * 1000) },
      });
    }
  });

  it('non-VIP-created stocks are NOT verified', async () => {
    const user = await makeUser();
    const result = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'plain',
    });
    expect(result.stock.isVerified).toBe(false);
  });
});

// Helper for the cap edge-case tests: insert a Stock row directly,
// bypassing createStock's full pipeline (validation + cooldown + curve
// + holding + balance change). The cap arithmetic only depends on the
// Stock table; running the full pipeline 30 times for one assertion
// would push tests past the 30s timeout. This helper plants rows that
// look the same to the cap query.
async function plantStock(opts: {
  userId: string;
  createdAt: Date;
  isVerified?: boolean;
}): Promise<void> {
  await prisma.stock.create({
    data: {
      ticker: uniqueTicker(),
      displayName: 'planted',
      creatorId: opts.userId,
      cashIn: 0n,
      sharesOut: 0n,
      maxCashInCents: 0n,
      volume24hCents: 0n,
      holderCount: 0,
      status: 'ACTIVE',
      isVerified: opts.isVerified ?? false,
      createdAt: opts.createdAt,
    },
  });
}

describe('stock-creation cap window edge cases', () => {
  // Q1: confirms the cap window is CALENDAR-MONTH (UTC), not rolling
  // 30-day. We plant rows at a date that's BEFORE the start of the
  // current calendar month but WITHIN the last 30 days (the last hour
  // of the previous calendar month). A calendar window excludes them;
  // a rolling window would include them. Success of an 11th creation
  // therefore uniquely confirms calendar.
  it('uses a calendar-month window — stocks from the previous calendar month do not count toward the current cap', async () => {
    const user = await makeUser();
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    // 1 hour before the calendar-month boundary: always in the previous
    // calendar month, always within the last ~30 days regardless of
    // run date.
    const lastHourOfPrevMonth = new Date(monthStart.getTime() - 60 * 60 * 1000);
    for (let i = 0; i < MAX_STOCKS_PER_MONTH_FREE; i++) {
      await plantStock({ userId: user.id, createdAt: lastHourOfPrevMonth });
    }
    // 11th creation should succeed — calendar window says count=0 in
    // current month. A rolling-30-day window would say count=10 here
    // and reject with MonthlyLimitReachedError.
    const next = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'new month',
    });
    expect(next.stock).toBeDefined();
  });

  // Q2: a free user with N stocks who upgrades to VIP doesn't get a
  // fresh count. The cap check is "stocks created in this period,
  // regardless of tier-at-creation," so the upgrade just raises the
  // ceiling — it doesn't reset the floor. (Otherwise: free → 10 →
  // upgrade → 30 more → cancel → next month repeat = abuse.)
  it('counts free-tier stocks against the VIP cap on a mid-period upgrade (no fresh start)', async () => {
    const user = await makeUser();
    // Plant 9 "free user" stocks in the current calendar month. Use a
    // recent past timestamp so the creation cooldown passes for the
    // assertion attempt at the end.
    const recentPast = new Date(Date.now() - 60 * 60 * 1000);
    for (let i = 0; i < 9; i++) {
      await plantStock({ userId: user.id, createdAt: recentPast, isVerified: false });
    }
    await makeVip(user.id);
    // Plant 21 more "VIP user" stocks — total now 30 (= VIP cap).
    for (let i = 0; i < 21; i++) {
      await plantStock({ userId: user.id, createdAt: recentPast, isVerified: true });
    }
    // 31st should fail. If the implementation gave a "fresh start" on
    // upgrade, the count seen by createStock would be 21 (post-upgrade
    // only) and this would succeed.
    await expect(
      createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'over' }),
    ).rejects.toBeInstanceOf(MonthlyLimitReachedError);
    const total = await prisma.stock.count({ where: { creatorId: user.id } });
    expect(total).toBe(30);
  });

  // Q3: VIP lapse with stocks already over the free cap. The cap check
  // uses CURRENT VIP status (not historical) — so 25 stocks + lapse +
  // free-cap-of-10 = blocked. Existing stocks are not yanked.
  it('blocks new creation after VIP lapse when current free cap is below existing-stock count', async () => {
    const user = await makeUser();
    await makeVip(user.id);
    const recentPast = new Date(Date.now() - 60 * 60 * 1000);
    // 15 stocks created while VIP — over free cap (10), under VIP cap (30).
    for (let i = 0; i < 15; i++) {
      await plantStock({ userId: user.id, createdAt: recentPast, isVerified: true });
    }
    // Lapse VIP by pushing currentPeriodEnd into the past.
    // isVip() returns false for currentPeriodEnd <= now.
    await prisma.subscription.update({
      where: { userId: user.id },
      data: { currentPeriodEnd: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    });
    await expect(
      createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'after lapse' }),
    ).rejects.toBeInstanceOf(MonthlyLimitReachedError);
    // Existing stocks are NOT yanked — VIP lapse only affects future
    // creations + non-cosmetic perks. The 15 stocks remain; isVerified
    // also persists (Phase 7 spec: punishing the stock for the
    // creator's payment lapse feels bad).
    const remaining = await prisma.stock.findMany({
      where: { creatorId: user.id },
      select: { isVerified: true },
    });
    expect(remaining).toHaveLength(15);
    expect(remaining.every((s) => s.isVerified)).toBe(true);
  });
});

describe('VIP custom branding', () => {
  it('non-VIP cannot pass custom branding fields on create', async () => {
    const user = await makeUser();
    await expect(
      createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        displayName: 'no vip',
        customColorPrimary: '#C4FF00',
        customColorAccent: '#9BCC00',
      }),
    ).rejects.toBeInstanceOf(VipRequiredError);
  });

  it('VIP can pass a curated color palette + glyph', async () => {
    const user = await makeUser({ balance: STARTING_BALANCE_CENTS * 10n });
    await makeVip(user.id);
    const result = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'with branding',
      customColorPrimary: '#C4FF00',
      customColorAccent: '#9BCC00',
      customGlyphId: 'crown',
    });
    expect(result.stock.customColorPrimary).toBe('#C4FF00');
    expect(result.stock.customColorAccent).toBe('#9BCC00');
    expect(result.stock.customGlyphId).toBe('crown');
  });

  it('VIP gets InvalidVipBrandingError on a bogus color pair', async () => {
    const user = await makeUser({ balance: STARTING_BALANCE_CENTS * 10n });
    await makeVip(user.id);
    await expect(
      createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        displayName: 'bogus',
        customColorPrimary: '#FFFFFF', // not a curated pair head
        customColorAccent: '#000000',
      }),
    ).rejects.toBeInstanceOf(InvalidVipBrandingError);
  });

  it('updateStockBranding rejects non-VIP creators', async () => {
    const user = await makeUser();
    const stock = (
      await createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        displayName: 'plain',
      })
    ).stock;
    await expect(
      updateStockBranding({
        userId: user.id,
        stockId: stock.id,
        customGlyphId: 'crown',
      }),
    ).rejects.toBeInstanceOf(VipRequiredError);
  });

  it('updateStockBranding rejects non-creators', async () => {
    const owner = await makeUser({ balance: STARTING_BALANCE_CENTS * 10n });
    await makeVip(owner.id);
    const stock = (
      await createStock({
        userId: owner.id,
        ticker: uniqueTicker(),
        displayName: 'theirs',
      })
    ).stock;
    const stranger = await makeUser();
    await makeVip(stranger.id);
    await expect(
      updateStockBranding({
        userId: stranger.id,
        stockId: stock.id,
        customGlyphId: 'fire',
      }),
    ).rejects.toBeInstanceOf(VipRequiredError);
  });
});

describe('updateMyCosmetics', () => {
  it('non-VIP cannot update cosmetics', async () => {
    const user = await makeUser();
    await expect(
      updateMyCosmetics({ userId: user.id, vipUsernameColor: '#C4FF00' }),
    ).rejects.toBeInstanceOf(VipRequiredError);
  });

  it('VIP sets curated color + glow', async () => {
    const user = await makeUser();
    await makeVip(user.id);
    await updateMyCosmetics({
      userId: user.id,
      vipUsernameColor: '#C4FF00',
      vipUsernameGlow: true,
    });
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.vipUsernameColor).toBe('#C4FF00');
    expect(fresh?.vipUsernameGlow).toBe(true);
  });

  it('VIP rejects bogus color', async () => {
    const user = await makeUser();
    await makeVip(user.id);
    await expect(
      updateMyCosmetics({ userId: user.id, vipUsernameColor: '#123456' }),
    ).rejects.toBeInstanceOf(InvalidVipBrandingError);
  });

  it('display badges intersect with owned set (cannot set unowned badge)', async () => {
    const user = await makeUser();
    await makeVip(user.id);
    // Plant a single owned badge.
    await prisma.user.update({
      where: { id: user.id },
      data: { vipBadgeIds: ['whale_badge'] },
    });
    // Request to display two — only the owned one should land.
    await updateMyCosmetics({
      userId: user.id,
      displayBadgeIds: ['whale_badge', 'tycoon'],
    });
    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.vipBadgeIds).toEqual(['whale_badge']);
  });
});
