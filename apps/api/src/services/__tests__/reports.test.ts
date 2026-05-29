import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { forceDeleteStock } from '../admin-stock-actions.js';
import {
  ReportDuplicateError,
  ReportTargetMissingError,
  createReport,
  resolveReport,
} from '../reports.js';
import { createStock } from '../stocks.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_p6reports_';

async function makeUser(opts: { balance?: bigint; isAdmin?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? STARTING_BALANCE_CENTS * 5n,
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
  // Auto-flag system reports against test stocks.
  const seededStocks = await prisma.stock.findMany({
    where: { creator: { username: { startsWith: PREFIX } } },
    select: { id: true },
  });
  if (seededStocks.length > 0) {
    await prisma.moderationReport.deleteMany({
      where: { targetType: 'STOCK', targetId: { in: seededStocks.map((s) => s.id) } },
    });
  }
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

describe('createReport', () => {
  it('files a user-initiated report against a stock', async () => {
    const reporter = await makeUser();
    const creator = await makeUser();
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Bad Vibes',
    });
    const report = await createReport({
      reporterId: reporter.id,
      targetType: 'STOCK',
      targetId: stock.stock.id,
      reason: 'HATE_SPEECH',
      detail: 'this is bad',
    });
    expect(report.status).toBe('PENDING');
    expect(report.targetId).toBe(stock.stock.id);
    expect(report.reason).toBe('HATE_SPEECH');
    expect(report.detail).toBe('this is bad');
  });

  it('rejects a duplicate report (same reporter + target) with REPORT_DUPLICATE', async () => {
    const reporter = await makeUser();
    const creator = await makeUser();
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Once',
    });
    await createReport({
      reporterId: reporter.id,
      targetType: 'STOCK',
      targetId: stock.stock.id,
      reason: 'SPAM',
    });
    await expect(
      createReport({
        reporterId: reporter.id,
        targetType: 'STOCK',
        targetId: stock.stock.id,
        reason: 'OTHER',
      }),
    ).rejects.toBeInstanceOf(ReportDuplicateError);
  });

  it('rejects a report against a missing target', async () => {
    const reporter = await makeUser();
    await expect(
      createReport({
        reporterId: reporter.id,
        targetType: 'STOCK',
        targetId: 'does_not_exist_zzz',
        reason: 'SPAM',
      }),
    ).rejects.toBeInstanceOf(ReportTargetMissingError);
  });
});

describe('resolveReport', () => {
  it('marks the report resolved and writes a ModLog row', async () => {
    const reporter = await makeUser();
    const creator = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    const stock = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Resolve Test',
    });
    const report = await createReport({
      reporterId: reporter.id,
      targetType: 'STOCK',
      targetId: stock.stock.id,
      reason: 'SPAM',
    });
    const updated = await resolveReport({
      reportId: report.id,
      adminId: admin.id,
      status: 'REJECTED',
      resolution: 'no violation',
    });
    expect(updated.status).toBe('REJECTED');
    expect(updated.reviewedById).toBe(admin.id);
    expect(updated.reviewedAt).not.toBeNull();
    const modlog = await prisma.modLog.findFirst({
      where: { action: 'review_report', targetId: report.id, adminId: admin.id },
    });
    expect(modlog).not.toBeNull();
    expect(modlog?.reason).toContain('no violation');
  });
});

describe('approve + force-delete-stock action flow', () => {
  it('settles holders and credits them via REFUND transactions', async () => {
    const reporter = await makeUser();
    const creator = await makeUser();
    const buyer = await makeUser();
    const admin = await makeUser({ isAdmin: true });
    const created = await createStock({
      userId: creator.id,
      ticker: uniqueTicker(),
      displayName: 'Target',
    });
    const { executeBuy } = await import('../trades.js');
    await executeBuy({
      userId: buyer.id,
      stockId: created.stock.id,
      mode: 'cash',
      amount: 100_000n,
    });
    const report = await createReport({
      reporterId: reporter.id,
      targetType: 'STOCK',
      targetId: created.stock.id,
      reason: 'TARGETED_HARASSMENT',
    });
    await resolveReport({
      reportId: report.id,
      adminId: admin.id,
      status: 'APPROVED',
      resolution: 'force-delete',
    });
    const result = await forceDeleteStock({
      stockId: created.stock.id,
      adminId: admin.id,
      reason: 'spec scenario',
      settleHolders: true,
      refundCreator: false,
    });
    expect(result.holdersRefunded).toBeGreaterThanOrEqual(1);
    const refundTxn = await prisma.transaction.findFirst({
      where: { userId: buyer.id, reason: 'REFUND' },
    });
    expect(refundTxn).not.toBeNull();
  });
});
