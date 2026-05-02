import { LISTING_THRESHOLD_CENTS, STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { hourBucket } from '../../lib/time-buckets.js';
import { _clearDiscoveryCacheForTests, discoveryFeed, isStockTrending } from '../discovery.js';
import { createStock } from '../stocks.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_discovery_';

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
  _clearDiscoveryCacheForTests();
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

/**
 * Helper: synthesize StockTradeWindow rows directly so we can hit
 * the >=5 trade noise floor without spinning up 5 distinct buys
 * (which would also blow through the per-user createStock cooldown).
 */
async function bumpWindow(stockId: string, count: number, cashEachCents: bigint) {
  const bucket = hourBucket();
  for (let i = 0; i < count; i++) {
    await prisma.stockTradeWindow.upsert({
      where: { stockId_hourBucket: { stockId, hourBucket: bucket } },
      create: {
        stockId,
        hourBucket: bucket,
        cashFlowCents: cashEachCents,
        tradeCount: 1,
      },
      update: {
        cashFlowCents: { increment: cashEachCents },
        tradeCount: { increment: 1 },
      },
    });
  }
}

describe('discovery: trending', () => {
  it('higher-volume stocks rank above lower-volume ones (both still appear)', async () => {
    const noisy = await makeUser();
    const noisyStock = await createStock({
      userId: noisy.id,
      ticker: uniqueTicker(),
      displayName: 'Noisy',
    });
    const real = await makeUser();
    const realStock = await createStock({
      userId: real.id,
      ticker: uniqueTicker(),
      displayName: 'Real',
    });
    // 6 synthetic windows on `realStock` give it more 24h cashflow.
    // `noisyStock` only has its tiny createStock initial buy-in.
    // Trending now lists ALL active stocks (per the user's "never
    // empty" requirement) — assert ORDER, not exclusion.
    await bumpWindow(realStock.stock.id, 6, 100_000n);
    _clearDiscoveryCacheForTests();

    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'trending',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    const ids = feed.items.map((i) => i.stockId);
    expect(ids).toContain(realStock.stock.id);
    expect(ids).toContain(noisyStock.stock.id);
    expect(ids.indexOf(realStock.stock.id)).toBeLessThan(ids.indexOf(noisyStock.stock.id));
  });

  it('fallback: surfaces stocks even when nothing has cleared the trending noise floor', async () => {
    const c = await makeUser();
    const s = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Lonely',
    });
    // Only the createStock initial buy-in (well below the 5-trade
    // floor). Trending should still surface this stock — chip is
    // never a dead end.
    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'trending',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    expect(feed.items.length).toBeGreaterThan(0);
    expect(feed.items.map((i) => i.stockId)).toContain(s.stock.id);
  });

  it('isStockTrending agrees with discovery feed isTrending flag', async () => {
    const c = await makeUser();
    const s = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Consistency',
    });
    await bumpWindow(s.stock.id, 6, 100_000n);
    _clearDiscoveryCacheForTests();

    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'trending',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    const item = feed.items.find((i) => i.stockId === s.stock.id);
    expect(item).toBeDefined();
    const isTrending = await isStockTrending(s.stock.id);
    expect(isTrending).toBe(item?.isTrending);
  });
});

describe('discovery: top_gainers_24h', () => {
  it('fallback: surfaces stocks even when none have a 24h-old baseline', async () => {
    // Brand-new stocks have no PriceHistory row older than 24h, but
    // the relaxed top_gainers chip falls back to "any stock with any
    // baseline" and then to "any stock at all" so it still renders.
    const c = await makeUser();
    const fresh = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Fresh',
    });
    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'top_gainers_24h',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    const ids = feed.items.map((i) => i.stockId);
    expect(ids).toContain(fresh.stock.id);
  });
});

describe('discovery: newly_listed (relaxed → newest by createdAt)', () => {
  it('returns stocks regardless of cashIn — most-recent first', async () => {
    const a = await makeUser();
    const stockA = await createStock({
      userId: a.id,
      ticker: uniqueTicker(),
      displayName: 'A',
    });
    const b = await makeUser();
    const stockB = await createStock({
      userId: b.id,
      ticker: uniqueTicker(),
      displayName: 'B',
    });
    _clearDiscoveryCacheForTests();
    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'newly_listed',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    const ids = feed.items.map((i) => i.stockId);
    expect(ids).toContain(stockA.stock.id);
    expect(ids).toContain(stockB.stock.id);
    // Most recently created leads.
    const idxB = ids.indexOf(stockB.stock.id);
    const idxA = ids.indexOf(stockA.stock.id);
    expect(idxB).toBeLessThan(idxA);
  });
});

describe('discovery: listed (graduated only)', () => {
  it('only includes stocks with cashIn >= LISTING_THRESHOLD_CENTS', async () => {
    const c = await makeUser({ balance: STARTING_BALANCE_CENTS * 1000n });
    const small = await createStock({
      userId: c.id,
      ticker: uniqueTicker(),
      displayName: 'Small',
    });
    const big = await createStock({
      userId: (await makeUser({ balance: STARTING_BALANCE_CENTS * 1000n })).id,
      ticker: uniqueTicker(),
      displayName: 'Big',
    });
    // Force `big` past the listing threshold via direct mutation.
    await prisma.stock.update({
      where: { id: big.stock.id },
      data: {
        cashIn: LISTING_THRESHOLD_CENTS,
        listedAt: new Date(),
        status: 'LISTED',
      },
    });
    _clearDiscoveryCacheForTests();

    const viewer = await makeUser();
    const feed = await discoveryFeed({
      filter: 'listed',
      limit: 20,
      cursor: null,
      viewerUserId: viewer.id,
    });
    const ids = feed.items.map((i) => i.stockId);
    expect(ids).toContain(big.stock.id);
    expect(ids).not.toContain(small.stock.id);
  });
});
