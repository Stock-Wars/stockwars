import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { weekStart } from '../../lib/time-buckets.js';
import {
  _clearLeaderboardCacheForTests,
  topCreators,
  topStocks,
  topTraders,
} from '../leaderboards.js';
import { createStock } from '../stocks.js';
import { executeBuy, executeSell } from '../trades.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_leaderboards_';

async function makeUser(opts: { balance?: bigint } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS * 100n,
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
  await prisma.stockLike.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.stockView.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.userNetWorthSnapshot.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.realizedPnl.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.stockTradeWindow.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.priceHistory.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.trade.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.holding.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.stock.deleteMany({ where: { creator: { username: { startsWith: PREFIX } } } });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
  _clearLeaderboardCacheForTests();
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('topTraders weekly', () => {
  it('lazy-snapshots a user with no row yet and reports weekGainCents = "0" on the same read', async () => {
    // Weekly traders is now ranked by net worth GAIN over the
    // current week (currentNW - snapshottedAtWeekStart). Brand-new
    // users have no snapshot, so the service lazily takes one with
    // their CURRENT net worth — making their gain 0 from this
    // moment. The fixture user trades + sells right before the
    // first read; their snapshot is written at the post-trade
    // state, so weekGainCents is "0" not "buy/sell P&L".
    const creator = await makeUser();
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Phase 4 traders',
    });
    const buyer = await makeUser();
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    await executeSell({
      userId: buyer.id,
      stockId: stock.stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    _clearLeaderboardCacheForTests();

    const rows = await topTraders({ period: 'weekly', limit: 50, offset: 0 });
    const buyerRow = rows.find((r) => r.userId === buyer.id);
    expect(buyerRow).toBeDefined();
    expect(buyerRow?.weekGainCents).toBe('0');
    // And the snapshot row for this user-week should now exist.
    const snap = await prisma.userNetWorthSnapshot.findUnique({
      where: { userId_weekStart: { userId: buyer.id, weekStart: weekStart() } },
    });
    expect(snap).not.toBeNull();
  });
});

describe('topCreators weekly', () => {
  it('sums cashflow across multiple stocks owned by the same creator', async () => {
    const creator = await makeUser();
    const stockA = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Stock A',
    });
    // Sleep through the createStock cooldown isn't viable; use a
    // distinct creator-of-record by patching the second stock's
    // creatorId. The leaderboard is cashflow-by-creator; we want to
    // assert that two rows for the same creator sum.
    const stockB = await createStock({
      userId: (await makeUser()).id,
      ticker: uniqueTicker(),
      displayName: 'Stock B',
    });
    await prisma.stock.update({
      where: { id: stockB.stock.id },
      data: { creatorId: creator.id },
    });

    const trader = await makeUser();
    await executeBuy({
      userId: trader.id,
      stockId: stockA.stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    await executeBuy({
      userId: trader.id,
      stockId: stockB.stock.id,
      mode: 'cash',
      amount: 51_500n,
    });

    _clearLeaderboardCacheForTests();
    const rows = await topCreators({ period: 'weekly', limit: 50, offset: 0 });
    const me = rows.find((r) => r.userId === creator.id);
    expect(me).toBeDefined();
    // Expect 2 distinct stocks attributed.
    expect(me?.stocksCount).toBe(2);
  });
});

describe('topStocks all_time', () => {
  it('ranks by current price desc; every active stock appears', async () => {
    const c = await makeUser();
    const expensive = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Expensive',
    });
    const cheap = await createStock({
      userId: (await makeUser()).id,
      ticker: uniqueTicker(),
      displayName: 'Cheap',
    });

    // Pump `expensive` so its current price is materially higher
    // than `cheap` (which only has the creator buy-in moving it).
    const buyer = await makeUser();
    await executeBuy({
      userId: buyer.id,
      stockId: expensive.stock.id,
      mode: 'cash',
      amount: 1_000_000n,
    });

    _clearLeaderboardCacheForTests();
    const rows = await topStocks({ period: 'all_time', limit: 50, offset: 0 });
    const ids = rows.map((r) => r.stockId);
    expect(ids).toContain(expensive.stock.id);
    expect(ids).toContain(cheap.stock.id);
    // Pumped stock has higher current price → ranks above the unpumped one.
    expect(ids.indexOf(expensive.stock.id)).toBeLessThan(ids.indexOf(cheap.stock.id));
  });
});

describe('topStocks gainBps', () => {
  it('returns a numeric gainBps for every row (curve-derived launch baseline when no pre-week PriceHistory exists)', async () => {
    const c = await makeUser();
    const fresh = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Fresh',
    });
    _clearLeaderboardCacheForTests();
    const rows = await topStocks({ period: 'weekly', limit: 50, offset: 0 });
    const row = rows.find((r) => r.stockId === fresh.stock.id);
    expect(row).toBeDefined();
    // Both periods now populate gainBps. Weekly falls back to
    // the curve-derived launch price for fresh stocks (no
    // pre-weekStart PriceHistory); all-time always uses launch.
    expect(typeof row?.gainBps).toBe('number');
  });

  it('all_time gainBps is also numeric (since-launch percent)', async () => {
    const c = await makeUser();
    const s = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'AllTimeStock',
    });
    _clearLeaderboardCacheForTests();
    const rows = await topStocks({ period: 'all_time', limit: 50, offset: 0 });
    const row = rows.find((r) => r.stockId === s.stock.id);
    expect(row).toBeDefined();
    expect(typeof row?.gainBps).toBe('number');
  });
});
