import {
  CREATOR_INITIAL_BUYIN_CENTS,
  STARTING_BALANCE_CENTS,
  STOCK_CREATION_COOLDOWN_MS,
  STOCK_CREATION_COST_CENTS,
} from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CooldownActiveError, ProfanityRejectedError, TickerTakenError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { createStock } from '../stocks.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_stocks_';

async function makeUser(opts: { balance?: bigint; banned?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS,
      isBanned: opts.banned ?? false,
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
  // Order matters because of FKs.
  await prisma.priceHistory.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.trade.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.holding.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.stock.deleteMany({
    where: { creator: { username: { startsWith: PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('createStock', () => {
  it('charges $1,500 total ($1,000 burn + $500 buy-in) and seeds a Holding', async () => {
    const user = await makeUser();
    const ticker = uniqueTicker();
    const result = await createStock({
      userId: user.id,
      ticker,
      displayName: 'Hello world',
    });

    const expectedSpend = STOCK_CREATION_COST_CENTS + CREATOR_INITIAL_BUYIN_CENTS;
    expect(result.newBalanceCents).toBe(STARTING_BALANCE_CENTS - expectedSpend);

    expect(result.stock.ticker).toBe(ticker);
    expect(result.stock.cashIn).toBe(CREATOR_INITIAL_BUYIN_CENTS);
    expect(result.stock.sharesOut).toBeGreaterThan(0n);
    expect(result.stock.holderCount).toBe(1);
    // Phase 2 polish Fix 5: creator buy-in counts as volume so the trades
    // feed and 24h volume don't disagree on whether this row is a real trade.
    expect(result.stock.volume24hCents).toBe(CREATOR_INITIAL_BUYIN_CENTS);

    expect(result.holding.shares).toBe(result.stock.sharesOut);
    expect(result.holding.userId).toBe(user.id);
    // Cost basis is the cash that went on the curve — fee-free for the
    // creator buy-in. Avg cost is now derived at display time, not stored.
    expect(result.holding.totalCashSpentCents).toBe(CREATOR_INITIAL_BUYIN_CENTS);
    // Stock seeded with maxCashInCents == initial buy-in so ATH price is
    // immediately well-defined, not stuck at $0.
    expect(result.stock.maxCashInCents).toBe(CREATOR_INITIAL_BUYIN_CENTS);

    const txs = await prisma.transaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
    // STOCK_CREATION_FEE + TRADE_BUY (creator buy-in)
    expect(txs.map((t) => t.reason)).toEqual(['STOCK_CREATION_FEE', 'TRADE_BUY']);

    // Engagement milestone written.
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const milestones = fresh.engagementMilestones as Record<string, string>;
    expect(milestones.first_stock_created).toBeTruthy();
  });

  it('rejects a duplicate ticker (case-insensitive)', async () => {
    const user1 = await makeUser();
    const user2 = await makeUser();
    const ticker = uniqueTicker();
    await createStock({ userId: user1.id, ticker, displayName: 'first' });
    await expect(
      createStock({ userId: user2.id, ticker: ticker.toLowerCase(), displayName: 'second' }),
    ).rejects.toBeInstanceOf(TickerTakenError);
  });

  it('rejects a profane displayName', async () => {
    const user = await makeUser();
    await expect(
      createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'cunt energy' }),
    ).rejects.toBeInstanceOf(ProfanityRejectedError);
  });

  it('enforces cooldown between consecutive creations', async () => {
    const user = await makeUser({ balance: STARTING_BALANCE_CENTS * 10n });
    await createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'one' });
    await expect(
      createStock({ userId: user.id, ticker: uniqueTicker(), displayName: 'two' }),
    ).rejects.toBeInstanceOf(CooldownActiveError);
  });

  it('cooldown resets after pushing the prior stock back in time', async () => {
    const user = await makeUser({ balance: STARTING_BALANCE_CENTS * 10n });
    const first = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'one',
    });
    // Backdate the first creation past the cooldown window.
    await prisma.stock.update({
      where: { id: first.stock.id },
      data: { createdAt: new Date(Date.now() - STOCK_CREATION_COOLDOWN_MS - 1000) },
    });
    const second = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'two',
    });
    expect(second.stock.id).not.toBe(first.stock.id);
  });
});
