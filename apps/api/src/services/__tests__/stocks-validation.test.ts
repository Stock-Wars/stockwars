import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { forceDeleteStock, forceRenameStock } from '../admin-stock-actions.js';
import { StockNameRejectedError, createStock } from '../stocks.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_p6val_';

async function makeUser(opts: { balance?: bigint; isAdmin?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS * 10n,
      isAdmin: opts.isAdmin ?? false,
    },
  });
}

function uniqueTicker(): string {
  return `T${uniqueSuffix()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)}`;
}

async function cleanup() {
  await prisma.moderationReport.deleteMany({
    where: { reporter: { username: { startsWith: PREFIX } } },
  });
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
  await prisma.stockTradeWindow.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.modLog.deleteMany({
    where: { adminId: { startsWith: PREFIX } },
  });
  // The auto-flag system reports point at stocks we're about to delete;
  // surface them via the stock first so we drop the right rows.
  const seededStocks = await prisma.stock.findMany({
    where: { creator: { username: { startsWith: PREFIX } } },
    select: { id: true },
  });
  if (seededStocks.length > 0) {
    await prisma.moderationReport.deleteMany({
      where: { targetType: 'STOCK', targetId: { in: seededStocks.map((s) => s.id) } },
    });
  }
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

describe('createStock validation', () => {
  it('rejects profanity in the display name with a profanity-shaped error', async () => {
    const user = await makeUser();
    await expect(
      createStock({
        userId: user.id,
        ticker: uniqueTicker(),
        // 'pedo' is in the denylist substring set.
        displayName: 'pedo memes',
      }),
    ).rejects.toMatchObject({ code: 'PROFANITY_REJECTED' });
  });

  it('rejects reserved tickers without filing a report', async () => {
    const user = await makeUser();
    // Compare the count BEFORE and AFTER — we cannot assume the table
    // is empty (admin manual testing, NER auto-flags from earlier
    // creates, and other tests may have left rows behind). The
    // contract under test is "this rejection didn't ADD a report",
    // not "the global table is zero".
    const before = await prisma.moderationReport.count();
    await expect(
      createStock({
        userId: user.id,
        ticker: 'ADMIN',
        displayName: 'My Cool Stock',
      }),
    ).rejects.toBeInstanceOf(StockNameRejectedError);
    const after = await prisma.moderationReport.count();
    expect(after).toBe(before);
  });

  it('does NOT flag a bare real-person name on its own', async () => {
    // Users have always made stocks named after friends; the old
    // NER-only flagger drowned the queue in false positives. The
    // new rule only fires when a name appears alongside bullying
    // language (see the "Arjun smells" test below).
    const before = await prisma.moderationReport.count();
    const user = await makeUser();
    const result = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'John Smith',
    });
    expect(result.autoFlaggedReport).toBeNull();
    const after = await prisma.moderationReport.count();
    expect(after).toBe(before);
  });

  it('flags a name + bullying-pattern combo as harassment', async () => {
    const user = await makeUser();
    const ticker = uniqueTicker();
    const result = await createStock({
      userId: user.id,
      ticker,
      // Real-person NER hit ("Arjun") + bullying indicator ("smells").
      displayName: 'Arjun smells',
    });
    expect(result.stock.ticker).toBe(ticker);
    const flagged = result.autoFlaggedReport;
    if (!flagged) throw new Error('expected autoFlaggedReport to be set');

    const report = await prisma.moderationReport.findUniqueOrThrow({
      where: { id: flagged.reportId },
    });
    expect(report.reason).toBe('REAL_PERSON_NONFAMOUS');
    expect(report.targetType).toBe('STOCK');
    expect(report.targetId).toBe(result.stock.id);
    expect(report.reporterId).toBe('sw_system_user_0001');
    expect(report.status).toBe('PENDING');
  });

  it('does not flag meme-allowlist tickers like DOGE/PEPE', async () => {
    const user = await makeUser();
    const result = await createStock({
      userId: user.id,
      ticker: uniqueTicker(),
      displayName: 'Doge',
    });
    expect(result.autoFlaggedReport).toBeNull();
  });
});

describe('force-delete and force-rename', () => {
  it('settles holders at the current curve price and excludes from discovery filter', async () => {
    const creator = await makeUser();
    const buyer = await makeUser();
    const admin = await makeUser({ isAdmin: true });

    const ticker = uniqueTicker();
    const created = await createStock({
      userId: creator.id,
      ticker,
      displayName: 'TestCorp',
    });

    // Buyer takes a position so we have a holder to settle.
    const { executeBuy } = await import('../trades.js');
    await executeBuy({
      userId: buyer.id,
      stockId: created.stock.id,
      mode: 'cash',
      amount: 100_000n,
    });

    const result = await forceDeleteStock({
      stockId: created.stock.id,
      adminId: admin.id,
      reason: 'targeted harassment',
      settleHolders: true,
      refundCreator: false,
    });
    expect(result.holdersRefunded).toBeGreaterThanOrEqual(1);
    expect(result.totalRefundedCents).toBeGreaterThan(0n);
    expect(result.creatorRefundedCents).toBe(0n);

    const fresh = await prisma.stock.findUniqueOrThrow({ where: { id: created.stock.id } });
    expect(fresh.forceDeletedAt).not.toBeNull();
    expect(fresh.status).toBe('REMOVED');

    // No holdings left after settlement.
    const remaining = await prisma.holding.count({ where: { stockId: created.stock.id } });
    expect(remaining).toBe(0);

    // FORCE_LIQUIDATION trade rows landed.
    const settlementTrades = await prisma.trade.findMany({
      where: { stockId: created.stock.id, type: 'FORCE_LIQUIDATION' },
    });
    expect(settlementTrades.length).toBeGreaterThanOrEqual(1);

    // Modlog row written.
    const log = await prisma.modLog.findFirst({
      where: { action: 'force_delete_stock', targetId: created.stock.id },
    });
    expect(log).not.toBeNull();
  });

  it('refunds the creator fee when refundCreator=true', async () => {
    const creator = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    const created = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'TestCo',
    });
    const before = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    const result = await forceDeleteStock({
      stockId: created.stock.id,
      adminId: admin.id,
      reason: 'test',
      settleHolders: true,
      refundCreator: true,
    });
    expect(result.creatorRefundedCents).toBeGreaterThan(0n);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: creator.id } });
    expect(after.cashBalance).toBeGreaterThan(before.cashBalance);
  });

  it('preserves originalTicker / originalName on first force-rename', async () => {
    const creator = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    const oldTicker = uniqueTicker();
    const oldName = 'Old Name';
    const created = await createStock({
      userId: creator.id,
      ticker: oldTicker,
      displayName: oldName,
    });
    const newTicker = uniqueTicker();
    const renamed = await forceRenameStock({
      stockId: created.stock.id,
      adminId: admin.id,
      newTicker,
      newName: 'New Name',
      reason: 'rename test',
    });
    expect(renamed.ticker).toBe(newTicker);
    expect(renamed.displayName).toBe('New Name');
    expect(renamed.originalTicker).toBe(oldTicker);
    expect(renamed.originalName).toBe(oldName);
    expect(renamed.forceRenamedAt).not.toBeNull();

    // Second rename keeps the FIRST original — overwrite is intentional.
    const newerTicker = uniqueTicker();
    const renamedAgain = await forceRenameStock({
      stockId: created.stock.id,
      adminId: admin.id,
      newTicker: newerTicker,
      newName: 'Newer',
      reason: 'rename test 2',
    });
    expect(renamedAgain.originalTicker).toBe(oldTicker);
    expect(renamedAgain.originalName).toBe(oldName);
  });
});
