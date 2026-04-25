import type { Prisma, PrismaClient, TransactionReason } from '@stockwars/db';
import { InsufficientBalanceError, UserBannedError, UserNotFoundError } from '../lib/errors.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';

export type ApplyBalanceChangeInput = {
  userId: string;
  amountCents: bigint;
  reason: TransactionReason;
  externalRef?: string | null;
  metadata?: Prisma.InputJsonValue;
};

export type ApplyBalanceChangeResult = {
  newBalanceCents: bigint;
  alreadyApplied: boolean;
};

/**
 * Single source of truth for every balance change in the app.
 *
 * Atomicity comes from doing the balance read, mutation, and Transaction insert
 * inside one Prisma `$transaction`. Concurrent debits race on a guarded UPDATE
 * (cashBalance >= |amount|) so the second writer's update affects 0 rows and
 * we throw InsufficientBalanceError instead of clobbering the winner.
 *
 * Idempotency: if `externalRef` is supplied and a Transaction with that ref
 * already exists, return the recorded balance without applying again. Stripe,
 * Clerk webhooks, etc. can safely retry.
 */
export async function applyBalanceChange(
  input: ApplyBalanceChangeInput,
  client: PrismaClient | Prisma.TransactionClient = defaultPrisma,
): Promise<ApplyBalanceChangeResult> {
  const { userId, amountCents, reason, externalRef, metadata } = input;

  const run = async (
    tx: PrismaClient | Prisma.TransactionClient,
  ): Promise<ApplyBalanceChangeResult> => {
    if (externalRef) {
      const existing = await tx.transaction.findUnique({ where: { externalRef } });
      if (existing) {
        return { newBalanceCents: existing.balanceAfterCents, alreadyApplied: true };
      }
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, cashBalance: true, isBanned: true, banReason: true },
    });
    if (!user) throw new UserNotFoundError(userId);
    if (user.isBanned) throw new UserBannedError(userId, user.banReason);

    const balanceBefore = user.cashBalance;
    const balanceAfter = balanceBefore + amountCents;

    if (amountCents < 0n) {
      const debit = -amountCents;
      // Guarded conditional update: only succeeds if the balance hasn't moved
      // out from under us. Returns count, not row, so we can detect races.
      const updated = await tx.user.updateMany({
        where: { id: userId, cashBalance: { gte: debit }, isBanned: false },
        data: { cashBalance: { decrement: debit } },
      });
      if (updated.count === 0) {
        // Either insufficient funds or banned mid-flight; re-read for accurate error.
        const reread = await tx.user.findUnique({
          where: { id: userId },
          select: { cashBalance: true, isBanned: true, banReason: true },
        });
        if (!reread) throw new UserNotFoundError(userId);
        if (reread.isBanned) throw new UserBannedError(userId, reread.banReason);
        throw new InsufficientBalanceError(reread.cashBalance, debit);
      }
    } else if (amountCents > 0n) {
      await tx.user.update({
        where: { id: userId },
        data: { cashBalance: { increment: amountCents } },
      });
    }
    // amountCents === 0n still records a Transaction row (admin no-op, etc.)

    await tx.transaction.create({
      data: {
        userId,
        amountCents,
        balanceBeforeCents: balanceBefore,
        balanceAfterCents: balanceAfter,
        reason,
        externalRef: externalRef ?? null,
        metadata: metadata ?? undefined,
      },
    });

    return { newBalanceCents: balanceAfter, alreadyApplied: false };
  };

  // If we're already inside a caller-supplied transaction, reuse it; otherwise
  // open one. Avoids nested $transaction calls (Prisma forbids them).
  if ('$transaction' in client && typeof client.$transaction === 'function') {
    return (client as PrismaClient).$transaction((tx) => run(tx), {
      isolationLevel: 'Serializable',
    });
  }
  return run(client);
}
