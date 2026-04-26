import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { InsufficientBalanceError, UserBannedError, UserNotFoundError } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { applyBalanceChange } from '../balance.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const TEST_USER_PREFIX = 'test_balance_';

async function makeUser(opts: { balance: bigint; banned?: boolean }) {
  return prisma.user.create({
    data: {
      username: `${TEST_USER_PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: opts.balance,
      isBanned: opts.banned ?? false,
      banReason: opts.banned ? 'test' : null,
    },
  });
}

async function cleanup() {
  // Order matters because of FKs.
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: TEST_USER_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_USER_PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('applyBalanceChange', () => {
  it('credits a positive amount and writes a Transaction row', async () => {
    const user = await makeUser({ balance: 0n });
    const result = await applyBalanceChange({
      userId: user.id,
      amountCents: 1000n,
      reason: 'SIGNUP_BONUS',
    });
    expect(result.newBalanceCents).toBe(1000n);
    expect(result.alreadyApplied).toBe(false);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(1000n);

    const txs = await prisma.transaction.findMany({ where: { userId: user.id } });
    expect(txs).toHaveLength(1);
    expect(txs[0]?.balanceBeforeCents).toBe(0n);
    expect(txs[0]?.balanceAfterCents).toBe(1000n);
  });

  it('debits a negative amount when funds are sufficient', async () => {
    const user = await makeUser({ balance: 5000n });
    const result = await applyBalanceChange({
      userId: user.id,
      amountCents: -1500n,
      reason: 'TRADE_BUY',
    });
    expect(result.newBalanceCents).toBe(3500n);
  });

  it('rejects a debit that would take the balance negative', async () => {
    const user = await makeUser({ balance: 100n });
    await expect(
      applyBalanceChange({ userId: user.id, amountCents: -101n, reason: 'TRADE_BUY' }),
    ).rejects.toBeInstanceOf(InsufficientBalanceError);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(100n);
    const txs = await prisma.transaction.count({ where: { userId: user.id } });
    expect(txs).toBe(0);
  });

  it('only allows one of N concurrent full-balance debits to succeed', async () => {
    const user = await makeUser({ balance: 1000n });
    const debits = Array.from({ length: 5 }, () =>
      applyBalanceChange({ userId: user.id, amountCents: -1000n, reason: 'TRADE_BUY' }).catch(
        (e) => e,
      ),
    );
    const results = await Promise.all(debits);
    // The safety invariant is "exactly one debit goes through" — the others
    // may surface as InsufficientBalanceError (guarded UPDATE matched 0 rows)
    // OR as a Prisma serialization conflict from the Serializable isolation
    // level under contention. Both mean "this debit didn't apply." Assert the
    // observable end state, not the failure shape.
    const successes = results.filter((r) => !(r instanceof Error));
    const failures = results.filter((r) => r instanceof Error);
    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(0n);
    const txs = await prisma.transaction.count({ where: { userId: user.id } });
    expect(txs).toBe(1);
  });

  it('is idempotent on externalRef', async () => {
    const user = await makeUser({ balance: 0n });
    const ref = `ext_${Date.now()}_${Math.random()}`;
    const a = await applyBalanceChange({
      userId: user.id,
      amountCents: 500n,
      reason: 'STRIPE_PURCHASE',
      externalRef: ref,
    });
    const b = await applyBalanceChange({
      userId: user.id,
      amountCents: 500n,
      reason: 'STRIPE_PURCHASE',
      externalRef: ref,
    });
    expect(a.alreadyApplied).toBe(false);
    expect(b.alreadyApplied).toBe(true);
    expect(b.newBalanceCents).toBe(500n);

    const fresh = await prisma.user.findUnique({ where: { id: user.id } });
    expect(fresh?.cashBalance).toBe(500n);
    const txs = await prisma.transaction.count({ where: { userId: user.id } });
    expect(txs).toBe(1);
  });

  it('throws UserBannedError for banned users', async () => {
    const user = await makeUser({ balance: 1000n, banned: true });
    await expect(
      applyBalanceChange({ userId: user.id, amountCents: 100n, reason: 'ADMIN_ADJUSTMENT' }),
    ).rejects.toBeInstanceOf(UserBannedError);
  });

  it('throws UserNotFoundError for unknown ids', async () => {
    await expect(
      applyBalanceChange({
        userId: 'nonexistent_id_xxx',
        amountCents: 100n,
        reason: 'ADMIN_ADJUSTMENT',
      }),
    ).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
