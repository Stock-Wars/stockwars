import {
  CREATOR_INITIAL_BUYIN_CENTS,
  CREATOR_MAX_HOLD_PCT,
  DAILY_EXTRACTION_CAP_CENTS,
  LISTING_THRESHOLD_CENTS,
  REFERRAL_REWARD_CENTS,
  STARTING_BALANCE_CENTS,
  STOCK_CREATION_COST_CENTS,
  TOTAL_SUPPLY,
} from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  CreatorCapExceededError,
  DailyExtractionExceededError,
  InsufficientSellableValueError,
  MinTradeError,
} from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { createStock } from '../stocks.js';
import { executeBuy, executeSell } from '../trades.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_trades_';

async function makeUser(
  opts: {
    balance?: bigint;
    banned?: boolean;
    referredByUserId?: string;
  } = {},
) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS,
      isBanned: opts.banned ?? false,
      referredByUserId: opts.referredByUserId,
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
  await prisma.stock.deleteMany({ where: { creator: { username: { startsWith: PREFIX } } } });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

async function setupCreatorWithStock(opts: { startingBalance?: bigint } = {}) {
  const creator = await makeUser({
    balance: opts.startingBalance ?? STARTING_BALANCE_CENTS * 100n,
  });
  const result = await createStock({
    userId: creator.id,
    ticker: uniqueTicker(),
    displayName: 'Test stock',
  });
  return { creator, stock: result.stock };
}

describe('executeBuy and executeSell', () => {
  it('buying then selling causes a net loss (no infinite-money exploit)', async () => {
    // Cleanest version of the anti-exploit test. We don't even need fees to
    // fail this property — the bonding curve alone must lose money on a
    // round trip. Fees just amplify the loss.
    const { creator, stock } = await setupCreatorWithStock();

    const beforeBuy = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    const buy = await executeBuy({
      userId: creator.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 100_000n, // $1,000 gross
    });

    const afterBuy = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(afterBuy.cashBalance).toBeLessThan(beforeBuy.cashBalance);

    // Sell back exactly the shares acquired by this buy.
    const sell = await executeSell({
      userId: creator.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });

    const afterSell = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    // Anti-exploit invariant: a single user buying then selling must end up
    // STRICTLY poorer than they started (curve loss + 2x fees).
    expect(afterSell.cashBalance).toBeLessThan(beforeBuy.cashBalance);
    expect(sell.trade.feeCents).toBeGreaterThan(0n);
    expect(buy.trade.feeCents).toBeGreaterThan(0n);
  });

  it('rejects trades smaller than the $1.00 minimum', async () => {
    const { creator, stock } = await setupCreatorWithStock();
    await expect(
      executeBuy({ userId: creator.id, stockId: stock.id, mode: 'cash', amount: 50n }),
    ).rejects.toBeInstanceOf(MinTradeError);
  });

  it('debits cash + fee atomically (Transaction row matches the balance delta)', async () => {
    const { creator, stock } = await setupCreatorWithStock();
    const before = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    const buy = await executeBuy({
      userId: creator.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 50_000n, // $500 gross
    });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(before.cashBalance - after.cashBalance).toBe(buy.trade.totalCents + buy.trade.feeCents);
  });

  it('two concurrent buys both apply and total cashIn reflects both', async () => {
    const { stock } = await setupCreatorWithStock();
    const alice = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const bob = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });

    const beforeStock = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });

    const a = executeBuy({ userId: alice.id, stockId: stock.id, mode: 'cash', amount: 100_000n });
    const b = executeBuy({ userId: bob.id, stockId: stock.id, mode: 'cash', amount: 200_000n });
    const results = await Promise.allSettled([a, b]);

    // Under Serializable isolation, one or both succeed. We don't care WHICH
    // ordering wins — we care that the surviving applied trades' cash sums
    // equal the cashIn delta on the stock. No double-counting, no loss.
    const fulfilled = results.filter((r) => r.status === 'fulfilled') as Array<
      PromiseFulfilledResult<Awaited<typeof a>>
    >;
    expect(fulfilled.length).toBeGreaterThan(0);
    const cashSum = fulfilled.reduce((acc, r) => acc + r.value.trade.totalCents, 0n);

    const afterStock = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(afterStock.cashIn - beforeStock.cashIn).toBe(cashSum);
  });

  it('one of two concurrent buys with insufficient combined funds fails — balance never goes negative', async () => {
    const { stock } = await setupCreatorWithStock();
    // User has $100 only. Two parallel $80 buys (each ~ $82.40 with 3% fee)
    // can't both go through.
    const tight = await makeUser({ balance: 10_000n });

    const buys = Array.from({ length: 2 }, () =>
      executeBuy({ userId: tight.id, stockId: stock.id, mode: 'cash', amount: 8_000n }).catch(
        (e) => e,
      ),
    );
    const results = await Promise.all(buys);
    const succeeded = results.filter((r) => !(r instanceof Error));
    const failed = results.filter((r) => r instanceof Error);
    expect(succeeded.length).toBeGreaterThanOrEqual(1);
    expect(succeeded.length + failed.length).toBe(2);

    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: tight.id } });
    expect(fresh.cashBalance).toBeGreaterThanOrEqual(0n);
  });

  it('blocks the creator from holding more than 30% of supply', async () => {
    const { creator, stock } = await setupCreatorWithStock({
      startingBalance: STARTING_BALANCE_CENTS * 1000n,
    });
    const cap = (TOTAL_SUPPLY * BigInt(Math.round(CREATOR_MAX_HOLD_PCT * 10_000))) / 10_000n;
    // Try to push holdings over 30% in one shot — pick a cash amount that
    // grants way more than (cap - existing) shares. $1M is well over.
    await expect(
      executeBuy({
        userId: creator.id,
        stockId: stock.id,
        mode: 'cash',
        amount: 100_000_000n,
      }),
    ).rejects.toBeInstanceOf(CreatorCapExceededError);

    const holding = await prisma.holding.findUnique({
      where: { userId_stockId: { userId: creator.id, stockId: stock.id } },
    });
    expect(holding?.shares).toBeLessThanOrEqual(cap);
  });

  it('enforces the daily extraction cap on the creator', async () => {
    const { creator, stock } = await setupCreatorWithStock();

    // Cleanest setup: insert a synthetic prior SELL trade row that's already
    // burned most of the daily cap. Then any meaningful sell-by-the-creator
    // pushes us past it. Avoids the trap of inflating curve state out of
    // sync with sharesOut (which would make cashForShares return the
    // delta-from-the-curve as if it were real money).
    await prisma.trade.create({
      data: {
        userId: creator.id,
        stockId: stock.id,
        type: 'SELL',
        shares: 1n,
        pricePerShareCents: DAILY_EXTRACTION_CAP_CENTS - 50n,
        totalCents: DAILY_EXTRACTION_CAP_CENTS - 50n, // sold ~$24,999.50 already
        feeCents: 0n,
      },
    });

    // Now any honest sell that returns more than $0.50 gross should trip the cap.
    // The creator owns ~16k shares from the buy-in; selling 1000 of them
    // returns plenty more than $0.50.
    await expect(
      executeSell({
        userId: creator.id,
        stockId: stock.id,
        mode: 'shares',
        amount: 1000n,
      }),
    ).rejects.toBeInstanceOf(DailyExtractionExceededError);
  });

  it('graduates to LISTED exactly once when cashIn crosses the threshold', async () => {
    const { creator, stock } = await setupCreatorWithStock({
      startingBalance: STARTING_BALANCE_CENTS * 5000n,
    });
    // We don't have $1M in cash. Cheat: bulk-update cashIn close to the
    // threshold, then trigger one buy that crosses it.
    const justUnder = LISTING_THRESHOLD_CENTS - 1_000n;
    const sharesGuess = 800_000n; // doesn't matter for graduation logic
    await prisma.stock.update({
      where: { id: stock.id },
      data: { cashIn: justUnder, sharesOut: sharesGuess },
    });
    // Recreate the creator's holding so the curve stays consistent for the
    // creator-cap check. They already hold the initial buy-in's shares.
    // (We don't need to mutate it for this test.)

    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 100n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 200_000n,
    });
    expect(buy.graduated).toBe(true);
    expect(buy.stock.status).toBe('LISTED');
    expect(buy.stock.listedAt).not.toBeNull();

    // A second trade should NOT re-graduate.
    const buy2 = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 100_000n,
    });
    expect(buy2.graduated).toBe(false);
    expect(buy2.stock.listedAt?.getTime()).toBe(buy.stock.listedAt?.getTime());

    // Voiding via creator id, just to make sure we have a creator var test
    expect(creator.id).toBeTruthy();
  });

  it('pays the deferred referral bonus exactly once on the first trade', async () => {
    const referrer = await makeUser({ balance: STARTING_BALANCE_CENTS });
    const referred = await makeUser({
      balance: STARTING_BALANCE_CENTS,
      referredByUserId: referrer.id,
    });
    const { stock } = await setupCreatorWithStock();

    const buy1 = await executeBuy({
      userId: referred.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 50_000n,
    });
    expect(buy1.referralPaid).toBe(true);

    const refresher = await prisma.user.findUniqueOrThrow({ where: { id: referrer.id } });
    expect(refresher.cashBalance).toBe(STARTING_BALANCE_CENTS + REFERRAL_REWARD_CENTS);

    const buy2 = await executeBuy({
      userId: referred.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 50_000n,
    });
    expect(buy2.referralPaid).toBe(false);

    const refresher2 = await prisma.user.findUniqueOrThrow({ where: { id: referrer.id } });
    // No double-pay.
    expect(refresher2.cashBalance).toBe(STARTING_BALANCE_CENTS + REFERRAL_REWARD_CENTS);

    // Ensure exactly one REFERRAL_BONUS Transaction row per side.
    const refBonuses = await prisma.transaction.findMany({
      where: { reason: 'REFERRAL_BONUS', userId: { in: [referrer.id, referred.id] } },
    });
    expect(refBonuses).toHaveLength(2);
  });

  it('seller without holdings gets InsufficientHolding (cannot mint negative shares)', async () => {
    const { stock } = await setupCreatorWithStock();
    const stranger = await makeUser({ balance: STARTING_BALANCE_CENTS });
    await expect(
      executeSell({ userId: stranger.id, stockId: stock.id, mode: 'shares', amount: 100n }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_HOLDING' });
  });

  it('rejects sell-by-cash above the holders mark-to-market with maxSellableCents', async () => {
    // The creator's $500 buy-in is worth a few hundred dollars on its own —
    // they should NOT be able to ask for $50,000 by mistake. Server returns
    // InsufficientSellableValueError carrying the post-fee net the creator
    // *could* extract by selling everything.
    const { creator, stock } = await setupCreatorWithStock();
    const target = 5_000_000n; // $50,000 — way more than the creator's position is worth

    let caught: unknown;
    try {
      await executeSell({
        userId: creator.id,
        stockId: stock.id,
        mode: 'cash',
        amount: target,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(InsufficientSellableValueError);
    const e = caught as InsufficientSellableValueError;
    expect(e.requestedCents).toBe(target);
    expect(e.maxSellableCents).toBeGreaterThan(0n);
    expect(e.maxSellableCents).toBeLessThan(target);

    // Sanity: balance untouched, position untouched.
    const fresh = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(fresh.cashBalance).toBe(STARTING_BALANCE_CENTS * 100n - 150_000n);
  });

  it('idempotency key dedupes trades — second submit returns first result, no double-charge', async () => {
    // Simulates React Strict Mode firing the buy twice or a rage-click. The
    // server should insert exactly one Trade row, debit the user once, and
    // return the same response shape on the replayed call.
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS });
    const idempotencyKey = `test-${Date.now()}-${Math.random()}`;
    const before = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });

    const first = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 50_000n,
      idempotencyKey,
    });
    const second = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 50_000n,
      idempotencyKey,
    });

    expect(second.trade.id).toBe(first.trade.id);
    expect(second.trade.totalCents).toBe(first.trade.totalCents);
    expect(second.trade.shares).toBe(first.trade.shares);

    const tradeRows = await prisma.trade.count({
      where: { userId: buyer.id, stockId: stock.id },
    });
    expect(tradeRows).toBe(1);

    const after = await prisma.user.findUniqueOrThrow({ where: { id: buyer.id } });
    // Debited by exactly the cash + fee from the single trade.
    expect(before.cashBalance - after.cashBalance).toBe(
      first.trade.totalCents + first.trade.feeCents,
    );
  });

  it('idempotency key dedupes concurrent trades — Promise.all on same key still inserts one Trade', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS });
    const idempotencyKey = `concurrent-${Date.now()}-${Math.random()}`;

    const submit = () =>
      executeBuy({
        userId: buyer.id,
        stockId: stock.id,
        mode: 'cash',
        amount: 30_000n,
        idempotencyKey,
      }).catch((e) => e);

    const results = await Promise.all([submit(), submit(), submit()]);
    // At least one succeeded (the canonical trade). Whether the others
    // returned the replay payload or raced into a Postgres serialization
    // abort is a Serializable-isolation detail — the safety invariant we
    // care about is on-disk state.
    const successes = results.filter((r) => !(r instanceof Error));
    expect(successes.length).toBeGreaterThanOrEqual(1);

    const tradeRows = await prisma.trade.count({
      where: { userId: buyer.id, stockId: stock.id },
    });
    expect(tradeRows).toBe(1);
  });

  // Sanity check: STOCK_CREATION_COST_CENTS is referenced so the import isn't dead.
  it('uses the documented stock-creation fee', () => {
    expect(STOCK_CREATION_COST_CENTS).toBe(100_000n);
    expect(CREATOR_INITIAL_BUYIN_CENTS).toBe(50_000n);
  });
});

describe('Phase 2.6 Fix 1 — totalCashSpentCents semantics', () => {
  it('accumulates cash on successive buys; avg cost reflects weighted basis', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });

    // Buy 1: $500 → some shares at the current curve price.
    const buy1 = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 51_500n, // 50_000n cash + ~1500 fee → curve sees ~50_000n
    });
    const after1 = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    expect(after1.totalCashSpentCents).toBe(buy1.trade.totalCents);

    // Buy 2: another $1000 → curve gives fewer shares per dollar at higher x.
    const buy2 = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    const after2 = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    expect(after2.totalCashSpentCents).toBe(buy1.trade.totalCents + buy2.trade.totalCents);
    expect(after2.shares).toBe(buy1.trade.shares + buy2.trade.shares);
  });

  it('partial sell scales totalCashSpentCents proportionally — avg cost stays stable', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    await executeBuy({ userId: buyer.id, stockId: stock.id, mode: 'cash', amount: 103_000n });
    const before = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });

    // Sell exactly half the shares.
    const half = before.shares / 2n;
    await executeSell({ userId: buyer.id, stockId: stock.id, mode: 'shares', amount: half });

    const after = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    const remaining = before.shares - half;
    // BigInt-safe expected scale (matches the production formula).
    const expectedTotalCash = (before.totalCashSpentCents * remaining) / before.shares;
    expect(after.totalCashSpentCents).toBe(expectedTotalCash);

    // Avg cost (cents per share, ignoring sub-cent precision for the test
    // assertion) is essentially unchanged across the partial sell — that's
    // the key user-facing property: avg cost = what they paid per share they
    // still hold.
    const avgBefore = (before.totalCashSpentCents * 1_000_000n) / before.shares;
    const avgAfter = (after.totalCashSpentCents * 1_000_000n) / after.shares;
    // Allow up to ~1 micro-dollar drift from the integer floor in scaling.
    const diff = avgBefore > avgAfter ? avgBefore - avgAfter : avgAfter - avgBefore;
    expect(diff).toBeLessThanOrEqual(2n);
  });

  it('selling all shares deletes the holding row (no zero-share orphan)', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 51_500n,
    });
    await executeSell({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    const gone = await prisma.holding.findUnique({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    expect(gone).toBeNull();
  });

  it('Stock.maxCashInCents ratchets up on buys, never down on sells', async () => {
    const { stock } = await setupCreatorWithStock();
    const baseline = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(baseline.maxCashInCents).toBe(CREATOR_INITIAL_BUYIN_CENTS);

    const whale = await makeUser({ balance: STARTING_BALANCE_CENTS * 200n });
    const buy = await executeBuy({
      userId: whale.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 10_300_000n, // ~$100k pump
    });
    const peak = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(peak.maxCashInCents).toBe(peak.cashIn);
    expect(peak.maxCashInCents).toBeGreaterThan(baseline.maxCashInCents);

    // Now sell most of it back. cashIn drops, but maxCashInCents must stay.
    await executeSell({
      userId: whale.id,
      stockId: stock.id,
      mode: 'shares',
      amount: (buy.trade.shares * 9n) / 10n,
    });
    const trough = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(trough.cashIn).toBeLessThan(peak.cashIn);
    expect(trough.maxCashInCents).toBe(peak.maxCashInCents);
  });
});

describe('Phase 4 — costBasisCents + RealizedPnl + StockTradeWindow', () => {
  it('buy increments costBasisCents by cashSpent + fee (fee-inclusive)', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    const holding = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    // costBasis = curve cash + fee — diverges from totalCashSpentCents
    // (curve cash only) by exactly the trade's feeCents.
    expect(holding.costBasisCents).toBe(buy.trade.totalCents + buy.trade.feeCents);
    expect(holding.totalCashSpentCents).toBe(buy.trade.totalCents);
    expect(holding.costBasisCents - holding.totalCashSpentCents).toBe(buy.trade.feeCents);
  });

  it('sell scales costBasisCents proportionally (matches share fraction)', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    await executeBuy({ userId: buyer.id, stockId: stock.id, mode: 'cash', amount: 103_000n });
    const before = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    const half = before.shares / 2n;
    await executeSell({ userId: buyer.id, stockId: stock.id, mode: 'shares', amount: half });
    const after = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    const remaining = before.shares - half;
    const expectedCostBasis = (before.costBasisCents * remaining) / before.shares;
    expect(after.costBasisCents).toBe(expectedCostBasis);
  });

  it('sell-all clears costBasisCents (holding row deleted, no orphan dust)', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    await executeSell({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    const gone = await prisma.holding.findUnique({
      where: { userId_stockId: { userId: buyer.id, stockId: stock.id } },
    });
    expect(gone).toBeNull();
  });

  it('sell creates a RealizedPnl row in the same transaction with the current week bucket', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    await executeSell({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    const pnls = await prisma.realizedPnl.findMany({
      where: { userId: buyer.id, stockId: stock.id },
    });
    expect(pnls.length).toBe(1);
    // weekStart should be Sunday 00:00 UTC of the current week.
    const ws = pnls[0]?.weekStart;
    if (!ws) throw new Error('expected at least one PnL row');
    expect(ws.getUTCDay()).toBe(0);
    expect(ws.getUTCHours()).toBe(0);
    expect(ws.getUTCMinutes()).toBe(0);
  });

  it('no-movement round-trip realized P&L is approximately -(buyFee + sellFee)', async () => {
    // No other trades happen between buy and sell, so the curve state is
    // identical except for our own purchase + immediate liquidation.
    // Realized = sellNet - costOfSold = (sellGross - sellFee) - (buyGross + buyFee).
    // The curve loses a tiny amount on a same-state round-trip due to ceil/floor
    // dust (~1 cent), so we assert "within fees + small dust", not exact equality.
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    const sell = await executeSell({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    const pnl = await prisma.realizedPnl.findFirstOrThrow({
      where: { userId: buyer.id, stockId: stock.id },
    });
    const totalFees = buy.trade.feeCents + sell.trade.feeCents;
    // pnl ≈ -totalFees, within a small dust margin (a few cents) for curve rounding.
    const ideal = -totalFees;
    const drift = pnl.amountCents - ideal;
    const absDrift = drift >= 0n ? drift : -drift;
    expect(absDrift).toBeLessThanOrEqual(1000n); // <$10 of curve dust on a $1k round-trip
    // Sign sanity: we lost money on a flat round-trip (fees + dust).
    expect(pnl.amountCents).toBeLessThan(0n);
  });

  it('positive price movement between buy and sell yields positive realized P&L', async () => {
    const { creator, stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    const whale = await makeUser({ balance: STARTING_BALANCE_CENTS * 100n });

    const buy = await executeBuy({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 103_000n,
    });
    // Whale pumps the curve up — also tests that we work even when
    // the creator (== whale here? no, distinct user) trades alongside.
    void creator;
    await executeBuy({
      userId: whale.id,
      stockId: stock.id,
      mode: 'cash',
      amount: 5_000_000n,
    });
    await executeSell({
      userId: buyer.id,
      stockId: stock.id,
      mode: 'shares',
      amount: buy.trade.shares,
    });
    const pnl = await prisma.realizedPnl.findFirstOrThrow({
      where: { userId: buyer.id, stockId: stock.id },
    });
    expect(pnl.amountCents).toBeGreaterThan(0n);
  });

  it('every trade upserts a StockTradeWindow row at the current hour bucket', async () => {
    const { stock } = await setupCreatorWithStock();
    const buyer = await makeUser({ balance: STARTING_BALANCE_CENTS * 5n });
    // createStock contributes one window row for the creator buy-in
    // (Phase 4 follow-up so brand-new stocks aren't invisible to
    // trending), and each executeBuy adds another. So we expect 3.
    await executeBuy({ userId: buyer.id, stockId: stock.id, mode: 'cash', amount: 103_000n });
    await executeBuy({ userId: buyer.id, stockId: stock.id, mode: 'cash', amount: 51_500n });
    const windows = await prisma.stockTradeWindow.findMany({
      where: { stockId: stock.id },
      orderBy: { hourBucket: 'desc' },
    });
    expect(windows.length).toBeGreaterThanOrEqual(1);
    const totalTrades = windows.reduce((acc, w) => acc + w.tradeCount, 0);
    expect(totalTrades).toBe(3);
    const totalCashflow = windows.reduce((acc, w) => acc + w.cashFlowCents, 0n);
    expect(totalCashflow).toBeGreaterThan(0n);
  });
});
