import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import type { FastifyBaseLogger } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { previousWeekStart, weekStart } from '../../lib/time-buckets.js';
import { uniqueReferralCode, uniqueSuffix } from '../../services/__tests__/_helpers.js';
import { createStock } from '../../services/stocks.js';
import { executeBuy, executeSell } from '../../services/trades.js';
import { runWeeklyReset } from '../weekly-reset.js';

const PREFIX = 'test_weeklyreset_';

const silentLogger = {
  level: 'silent',
  fatal: () => {},
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {},
  trace: () => {},
  child: () => silentLogger,
} as unknown as FastifyBaseLogger;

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
  await prisma.weeklyLeaderboardSnapshot.deleteMany({});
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
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('runWeeklyReset', () => {
  it('snapshots a finished week with the correct weekStart', async () => {
    // Generate fixture data and re-stamp it to LAST week so the
    // snapshot job (which targets the most recently finished week)
    // sees something to record. weekStart() is the current Sunday;
    // previousWeekStart() is the one before that.
    const creator = await makeUser();
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Snapshot test',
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

    const lastWeek = previousWeekStart();
    await prisma.realizedPnl.updateMany({
      where: { userId: buyer.id },
      data: { weekStart: lastWeek },
    });
    await prisma.stockTradeWindow.updateMany({
      where: { stockId: stock.stock.id },
      data: { hourBucket: lastWeek },
    });

    const result = await runWeeklyReset(silentLogger);
    expect(result.snapshotted.length).toBeGreaterThan(0);

    const snapshots = await prisma.weeklyLeaderboardSnapshot.findMany({
      where: { weekStart: lastWeek },
    });
    expect(snapshots.length).toBeGreaterThan(0);
    for (const s of snapshots) {
      expect(s.weekStart.getTime()).toBe(lastWeek.getTime());
      expect(s.weekEnd.getTime()).toBe(weekStart().getTime());
    }
  });

  it('idempotent: a second run for the same week is a no-op (no duplicates)', async () => {
    const creator = await makeUser();
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Idempotent',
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
    const lastWeek = previousWeekStart();
    await prisma.realizedPnl.updateMany({
      where: { userId: buyer.id },
      data: { weekStart: lastWeek },
    });
    await prisma.stockTradeWindow.updateMany({
      where: { stockId: stock.stock.id },
      data: { hourBucket: lastWeek },
    });

    await runWeeklyReset(silentLogger);
    await runWeeklyReset(silentLogger);

    const snapshots = await prisma.weeklyLeaderboardSnapshot.findMany({
      where: { weekStart: lastWeek },
    });
    // Each category should have at most one snapshot row, so total
    // unique (weekStart, category) tuples == row count.
    const uniques = new Set(snapshots.map((s) => `${s.weekStart.toISOString()}:${s.category}`));
    expect(uniques.size).toBe(snapshots.length);
  });
});
