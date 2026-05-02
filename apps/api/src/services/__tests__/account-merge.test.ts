import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { MergeAccountsError, externalRefFor, mergeAccounts } from '../account-merge.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const TEST_USER_PREFIX = 'test_merge_';
const TEST_STOCK_PREFIX = 'TM';

async function makeUser(opts: { balance?: bigint; isGuest?: boolean } = {}) {
  const suffix = uniqueSuffix();
  const prefix = opts.isGuest ? `guest_${suffix.slice(0, 6)}` : '';
  return prisma.user.create({
    data: {
      username: `${TEST_USER_PREFIX}${suffix}`.slice(0, 30),
      email: opts.isGuest ? `${prefix}@stockwars.app` : `${suffix.slice(0, 10)}@example.com`,
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance ?? 0n,
    },
  });
}

async function makeStock(creatorId: string) {
  // Two-letter prefix + suffix keeps tickers under the 10-char
  // alphanumeric limit Phase 0 enforced.
  const ticker = `${TEST_STOCK_PREFIX}${uniqueSuffix()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)}`;
  return prisma.stock.create({
    data: {
      ticker,
      displayName: `Test stock ${ticker}`,
      creatorId,
      cashIn: 0n,
      sharesOut: 0n,
    },
  });
}

async function makeHolding(opts: {
  userId: string;
  stockId: string;
  shares: bigint;
  cost: bigint;
}) {
  return prisma.holding.create({
    data: {
      userId: opts.userId,
      stockId: opts.stockId,
      shares: opts.shares,
      totalCashSpentCents: opts.cost,
      costBasisCents: opts.cost,
    },
  });
}

async function makeTrade(opts: { userId: string; stockId: string; type: 'BUY' | 'SELL' }) {
  return prisma.trade.create({
    data: {
      id: `trade_${uniqueSuffix().slice(0, 16)}`,
      userId: opts.userId,
      stockId: opts.stockId,
      type: opts.type,
      shares: 100n,
      pricePerShareCents: 100n,
      totalCents: 10_000n,
      feeCents: 100n,
    },
  });
}

async function cleanup() {
  // Order matters because of FKs. Transactions, RealizedPnl,
  // Holdings, etc. all reference User — delete the dependents
  // before the user row. The trickiest case is a successful merge
  // run, which renames the source's username from `test_merge_*`
  // to `deleted_<sourceId>` AND leaves the source's audit-trail
  // Transactions in place. The relational filter below catches
  // them all in one shot regardless of post-merge rename: any user
  // whose CURRENT username matches the test prefix OR whose
  // banReason marks them as merged-out.
  const testUserFilter = {
    OR: [
      { username: { startsWith: TEST_USER_PREFIX } },
      { banReason: { startsWith: 'merged_into:' } },
    ],
  };
  await prisma.transaction.deleteMany({
    where: { user: testUserFilter },
  });
  // Belt-and-suspenders for orphaned merge markers (target user
  // could have been deleted by an earlier failed run, leaving the
  // claim_recover transaction without a parent in the FK
  // direction).
  await prisma.transaction.deleteMany({
    where: {
      reason: 'ADMIN_ADJUSTMENT',
      externalRef: { startsWith: 'claim_recover:' },
    },
  });
  await prisma.realizedPnl.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.holding.deleteMany({
    where: {
      OR: [
        { user: { username: { startsWith: TEST_USER_PREFIX } } },
        { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
      ],
    },
  });
  await prisma.trade.deleteMany({
    where: {
      OR: [
        { user: { username: { startsWith: TEST_USER_PREFIX } } },
        { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
      ],
    },
  });
  await prisma.stockTradeWindow.deleteMany({
    where: { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
  });
  await prisma.priceHistory.deleteMany({
    where: { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
  });
  await prisma.stockLike.deleteMany({
    where: {
      OR: [
        { user: { username: { startsWith: TEST_USER_PREFIX } } },
        { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
      ],
    },
  });
  await prisma.stockView.deleteMany({
    where: {
      OR: [
        { user: { username: { startsWith: TEST_USER_PREFIX } } },
        { stock: { ticker: { startsWith: TEST_STOCK_PREFIX } } },
      ],
    },
  });
  await prisma.commentReaction.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.comment.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.notification.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.stock.deleteMany({ where: { ticker: { startsWith: TEST_STOCK_PREFIX } } });
  // Pick up users renamed to deleted_<id> by a successful merge.
  await prisma.user.deleteMany({
    where: { username: { startsWith: TEST_USER_PREFIX } },
  });
  await prisma.user.deleteMany({
    where: { banReason: { startsWith: 'merged_into:' } },
  });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('mergeAccounts', () => {
  it('moves stocks created, trades, and SETS target balance to source balance (no doubling)', async () => {
    // Critical regression test for the "balance doubled on signup"
    // bug: an earlier version added source.cashBalance to target's
    // existing $10k starting bonus, so a guest with $50k who signed
    // up landed at $60k. The fix sets target.cashBalance := source
    // .cashBalance — guest progress is preserved exactly, no
    // double-bonus stacking.
    const source = await makeUser({ balance: 1_500_000n, isGuest: true }); // guest had $15k
    const target = await makeUser({ balance: 1_000_000n }); // new account starts at $10k
    const stock = await makeStock(source.id);
    await makeTrade({ userId: source.id, stockId: stock.id, type: 'BUY' });

    const result = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });

    expect(result.alreadyApplied).toBe(false);
    expect(result.transferred.stocksCreated).toBe(1);
    expect(result.transferred.trades).toBe(1);
    // The reported credit IS the source's full balance — that's the
    // amount of "guest wealth" we promised to preserve, not the
    // delta we wrote to the ledger.
    expect(result.transferred.cashCreditedCents).toBe('1500000');

    const finalTarget = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    // EXACTLY source.cashBalance, NOT source + target.
    expect(finalTarget.cashBalance).toBe(1_500_000n);

    const finalSource = await prisma.user.findUniqueOrThrow({ where: { id: source.id } });
    expect(finalSource.cashBalance).toBe(0n);
    expect(finalSource.isDeleted).toBe(true);
    expect(finalSource.isBanned).toBe(true);
    expect(finalSource.banReason).toBe(`merged_into:${target.id}`);
    expect(finalSource.email).toBeNull();

    const updatedStock = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(updatedStock.creatorId).toBe(target.id);

    const trades = await prisma.trade.findMany({ where: { userId: target.id } });
    expect(trades).toHaveLength(1);
  });

  it('debits target when source had less than target (preserves guest progress, even if it is worse)', async () => {
    // Edge case: a guest who lost money, then signed up. We promised
    // to preserve their progress — that includes losses. Balance
    // ends at source's lower number, not target's $10k starting
    // bonus.
    const source = await makeUser({ balance: 300_000n, isGuest: true }); // guest had $3k (lost $7k)
    const target = await makeUser({ balance: 1_000_000n }); // new account at $10k

    const result = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });

    expect(result.alreadyApplied).toBe(false);
    const finalTarget = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(finalTarget.cashBalance).toBe(300_000n);

    // Audit trail: the ADMIN_ADJUSTMENT row carries the signed
    // delta (-$7k here) so an accountant can reconstruct what
    // happened without referring to the deleted source row.
    const sentinel = await prisma.transaction.findUnique({
      where: { externalRef: externalRefFor(source.id, target.id) },
    });
    expect(sentinel?.amountCents).toBe(-700_000n);
    expect(sentinel?.balanceBeforeCents).toBe(1_000_000n);
    expect(sentinel?.balanceAfterCents).toBe(300_000n);
  });

  it("transfers referredByUserId source→target so the original referrer's list points at the live account", async () => {
    // Setup: A referred B (a guest). B then signs up — that's the
    // merge from B-source onto B-target. After the merge, A's
    // /refer page should show B-target (the live claimed account),
    // not the soft-deleted B-source shell.
    const referrer = await makeUser({ balance: 0n });
    const sourceGuest = await makeUser({ balance: 0n, isGuest: true });
    await prisma.user.update({
      where: { id: sourceGuest.id },
      data: { referredByUserId: referrer.id },
    });
    const targetClaimed = await makeUser({ balance: 1_000_000n });

    await mergeAccounts({
      sourceUserId: sourceGuest.id,
      targetUserId: targetClaimed.id,
    });

    const finalSource = await prisma.user.findUniqueOrThrow({
      where: { id: sourceGuest.id },
    });
    const finalTarget = await prisma.user.findUniqueOrThrow({
      where: { id: targetClaimed.id },
    });
    // FK moved: source no longer carries the edge, target does.
    // A's `/refer` page query for users with referredByUserId = A
    // now finds target.
    expect(finalSource.referredByUserId).toBeNull();
    expect(finalTarget.referredByUserId).toBe(referrer.id);
  });

  it('does not overwrite an existing referredByUserId on target', async () => {
    // Edge case: the new account WAS itself referred by someone
    // before the merge ran. We must not silently re-attribute it
    // to the source's referrer — that would steal a referral
    // bonus from whoever brought target in.
    const referrerOfSource = await makeUser({ balance: 0n });
    const referrerOfTarget = await makeUser({ balance: 0n });
    const sourceGuest = await makeUser({ balance: 0n, isGuest: true });
    await prisma.user.update({
      where: { id: sourceGuest.id },
      data: { referredByUserId: referrerOfSource.id },
    });
    const targetClaimed = await makeUser({ balance: 1_000_000n });
    await prisma.user.update({
      where: { id: targetClaimed.id },
      data: { referredByUserId: referrerOfTarget.id },
    });

    await mergeAccounts({
      sourceUserId: sourceGuest.id,
      targetUserId: targetClaimed.id,
    });

    const finalTarget = await prisma.user.findUniqueOrThrow({
      where: { id: targetClaimed.id },
    });
    // Target keeps its own referrer — we don't clobber.
    expect(finalTarget.referredByUserId).toBe(referrerOfTarget.id);
  });

  it('preserves streak data: longer streak + most-recent claim cooldown carry over', async () => {
    // Without this transfer, a guest who claimed their daily bonus
    // 5 minutes ago and built a 4-day streak would, on signup, land
    // on a Day 1 streak with their claim cooldown reset — they'd
    // immediately be able to claim again, and they'd lose their
    // multi-day momentum.
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
    const source = await makeUser({ balance: 1_000_000n, isGuest: true });
    await prisma.user.update({
      where: { id: source.id },
      data: { streakDays: 4, lastDailyClaimAt: fiveMinAgo },
    });
    const target = await makeUser({ balance: 1_000_000n });
    // Target is a fresh account — streakDays defaults to 0,
    // lastDailyClaimAt is null.

    await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });

    const finalTarget = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(finalTarget.streakDays).toBe(4);
    expect(finalTarget.lastDailyClaimAt?.getTime()).toBe(fiveMinAgo.getTime());
  });

  it('merges holdings when both users hold the same stock (sums shares + cost)', async () => {
    const source = await makeUser({ balance: 0n, isGuest: true });
    const target = await makeUser({ balance: 0n });
    const stock = await makeStock(target.id);
    await makeHolding({ userId: source.id, stockId: stock.id, shares: 100n, cost: 5_000n });
    await makeHolding({ userId: target.id, stockId: stock.id, shares: 50n, cost: 2_500n });
    // Holder count was 2 because both users had a holding row.
    await prisma.stock.update({
      where: { id: stock.id },
      data: { holderCount: 2 },
    });

    const result = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });

    expect(result.transferred.holdingsMerged).toBe(1);
    expect(result.transferred.holdingsTransferred).toBe(0);

    const targetHolding = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: target.id, stockId: stock.id } },
    });
    expect(targetHolding.shares).toBe(150n);
    expect(targetHolding.totalCashSpentCents).toBe(7_500n);
    expect(targetHolding.costBasisCents).toBe(7_500n);

    const sourceHoldings = await prisma.holding.findMany({ where: { userId: source.id } });
    expect(sourceHoldings).toHaveLength(0);

    const updatedStock = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(updatedStock.holderCount).toBe(1);
  });

  it('transfers a holding when only the source has one (no merge)', async () => {
    const source = await makeUser({ balance: 0n, isGuest: true });
    const target = await makeUser({ balance: 0n });
    const stock = await makeStock(target.id);
    await makeHolding({ userId: source.id, stockId: stock.id, shares: 100n, cost: 5_000n });
    await prisma.stock.update({
      where: { id: stock.id },
      data: { holderCount: 1 },
    });

    const result = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });

    expect(result.transferred.holdingsTransferred).toBe(1);
    expect(result.transferred.holdingsMerged).toBe(0);

    const targetHolding = await prisma.holding.findUniqueOrThrow({
      where: { userId_stockId: { userId: target.id, stockId: stock.id } },
    });
    expect(targetHolding.shares).toBe(100n);

    // Holder count stays at 1 — same logical holder, just on a new id.
    const updatedStock = await prisma.stock.findUniqueOrThrow({ where: { id: stock.id } });
    expect(updatedStock.holderCount).toBe(1);
  });

  it('is a no-op on second run with the same (source, target) pair', async () => {
    // Setup: realistic merge with money + a trade + a holding.
    const source = await makeUser({ balance: 50_000n, isGuest: true });
    const target = await makeUser({ balance: 1_000_000n });
    const stock = await makeStock(source.id);
    await makeTrade({ userId: source.id, stockId: stock.id, type: 'BUY' });
    await makeHolding({ userId: source.id, stockId: stock.id, shares: 100n, cost: 5_000n });

    // First run.
    const first = await mergeAccounts({ sourceUserId: source.id, targetUserId: target.id });
    expect(first.alreadyApplied).toBe(false);
    expect(first.transferred.cashCreditedCents).toBe('50000');

    // Snapshot state after the first merge so we can compare.
    const targetAfterFirst = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    const sourceAfterFirst = await prisma.user.findUniqueOrThrow({ where: { id: source.id } });
    const adminTxsAfterFirst = await prisma.transaction.count({
      where: { externalRef: externalRefFor(source.id, target.id) },
    });
    const targetTradesAfterFirst = await prisma.trade.count({ where: { userId: target.id } });
    const targetHoldingsAfterFirst = await prisma.holding.count({ where: { userId: target.id } });

    // SET (not add): target balance equals source's, regardless of
    // what the new account's starting bonus was.
    expect(targetAfterFirst.cashBalance).toBe(50_000n);
    expect(sourceAfterFirst.cashBalance).toBe(0n);
    expect(adminTxsAfterFirst).toBe(1);
    expect(targetTradesAfterFirst).toBe(1);
    expect(targetHoldingsAfterFirst).toBe(1);

    // Second run with the same pair. Idempotency via the deterministic
    // externalRef should detect the prior merge and short-circuit.
    const second = await mergeAccounts({ sourceUserId: source.id, targetUserId: target.id });
    expect(second.alreadyApplied).toBe(true);
    expect(second.transferred.cashCreditedCents).toBe('0');
    expect(second.transferred.trades).toBe(0);

    // Crucially: state is identical to after the first run. No
    // double-credit, no double-transfer, no extra admin Transaction
    // row, no exception.
    const targetAfterSecond = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    const sourceAfterSecond = await prisma.user.findUniqueOrThrow({ where: { id: source.id } });
    const adminTxsAfterSecond = await prisma.transaction.count({
      where: { externalRef: externalRefFor(source.id, target.id) },
    });
    const targetTradesAfterSecond = await prisma.trade.count({ where: { userId: target.id } });
    const targetHoldingsAfterSecond = await prisma.holding.count({ where: { userId: target.id } });

    expect(targetAfterSecond.cashBalance).toBe(targetAfterFirst.cashBalance);
    expect(sourceAfterSecond.cashBalance).toBe(sourceAfterFirst.cashBalance);
    expect(adminTxsAfterSecond).toBe(adminTxsAfterFirst);
    expect(targetTradesAfterSecond).toBe(targetTradesAfterFirst);
    expect(targetHoldingsAfterSecond).toBe(targetHoldingsAfterFirst);
  });

  it('rejects merging a user into themselves', async () => {
    const u = await makeUser({ balance: 1n, isGuest: true });
    await expect(mergeAccounts({ sourceUserId: u.id, targetUserId: u.id })).rejects.toBeInstanceOf(
      MergeAccountsError,
    );
  });

  it('rejects when the source has already been merged elsewhere', async () => {
    const source = await makeUser({ balance: 1n, isGuest: true });
    const targetA = await makeUser({ balance: 0n });
    const targetB = await makeUser({ balance: 0n });

    await mergeAccounts({ sourceUserId: source.id, targetUserId: targetA.id });

    await expect(
      mergeAccounts({ sourceUserId: source.id, targetUserId: targetB.id }),
    ).rejects.toMatchObject({ code: 'source_already_merged' });
  });

  it('rejects when the target is banned (refuses to credit a banned account)', async () => {
    const source = await makeUser({ balance: 50_000n, isGuest: true });
    const target = await makeUser({ balance: 0n });
    await prisma.user.update({
      where: { id: target.id },
      data: { isBanned: true, banReason: 'test' },
    });

    await expect(
      mergeAccounts({ sourceUserId: source.id, targetUserId: target.id }),
    ).rejects.toMatchObject({ code: 'target_banned' });
  });

  it('writes the sentinel ADMIN_ADJUSTMENT Transaction with the signed delta and SETS target balance', async () => {
    const source = await makeUser({ balance: 0n, isGuest: true });
    const target = await makeUser({ balance: 1_000n });

    const result = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });
    expect(result.alreadyApplied).toBe(false);

    const sentinel = await prisma.transaction.findUnique({
      where: { externalRef: externalRefFor(source.id, target.id) },
    });
    expect(sentinel).not.toBeNull();
    expect(sentinel?.userId).toBe(target.id);
    // Target had $10, source had $0 — delta is -$10 (debit) so the
    // post-merge balance equals source's exactly.
    expect(sentinel?.amountCents).toBe(-1_000n);
    expect(sentinel?.balanceAfterCents).toBe(0n);

    const finalTarget = await prisma.user.findUniqueOrThrow({ where: { id: target.id } });
    expect(finalTarget.cashBalance).toBe(0n);

    // Re-run still no-ops because the sentinel exists.
    const second = await mergeAccounts({
      sourceUserId: source.id,
      targetUserId: target.id,
    });
    expect(second.alreadyApplied).toBe(true);
  });
});
