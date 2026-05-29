import type { Prisma, PrismaClient, TransactionReason } from '@stockwars/db';
import { InsufficientBalanceError, UserBannedError, UserNotFoundError } from '../lib/errors.js';
import { prisma as defaultPrisma } from '../lib/prisma.js';

export type ApplyBalanceChangeInput = {
  userId: string;
  amountCents: bigint;
  reason: TransactionReason;
  externalRef?: string | null;
  metadata?: Prisma.InputJsonValue;
  /**
   * Phase 7 refund support. When true, debits skip the
   * `cashBalance >= |amount|` guard and the balance is allowed to go
   * negative. ONLY use this for refunds — the user may have already
   * spent the cash they're being refunded for, and the right behavior
   * is "balance goes negative; holdings stay" (same as every real
   * trading product).
   *
   * Default false. Banned-user check still runs.
   */
  allowNegative?: boolean;
  /**
   * Perf escape hatch: skip the `Transaction.externalRef` idempotency
   * lookup. Only safe when the caller has ALREADY proven this is a
   * fresh apply via its own idempotency anchor (e.g. the trade
   * service's `replayTrade` check on the deterministic `Trade.id`).
   * `externalRef` is still written to the new Transaction row for
   * audit-trail purposes; this option only suppresses the round-trip
   * spent verifying it isn't a duplicate.
   *
   * If a true duplicate ever does slip through, the underlying
   * `@unique` constraint on `Transaction.externalRef` will still fire
   * a P2002 inside the transaction and roll the whole call back —
   * the safety property is preserved, just enforced at write time
   * instead of pre-check time.
   *
   * Default false. The trade service passes `true`; every other
   * caller (Stripe webhooks, signup bonus, admin grants) leaves it
   * false because they don't run their own dedupe.
   */
  skipExternalRefCheck?: boolean;
  /**
   * Perf escape hatch: skip the `tx.user.findUnique` re-read at the
   * top of `applyBalanceChange` by supplying the already-loaded user
   * row. The trade service's `loadUserOrThrow` reads the same user
   * row at the top of every trade transaction; passing it through
   * here avoids a duplicate round-trip (~50ms on each trade).
   *
   * Caller must guarantee:
   *   - The id matches `userId` in the request.
   *   - `cashBalance` reflects the row the same tx will UPDATE.
   *     (Reading inside the same tx satisfies this — SERIALIZABLE
   *     ensures we see a consistent snapshot.)
   *   - `isBanned` / `banReason` come from that same read.
   *
   * Default undefined — fall back to a fresh read.
   */
  preloadedUser?: {
    id: string;
    cashBalance: bigint;
    isBanned: boolean;
    banReason: string | null;
  };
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
  const {
    userId,
    amountCents,
    reason,
    externalRef,
    metadata,
    allowNegative = false,
    skipExternalRefCheck = false,
    preloadedUser,
  } = input;

  const run = async (
    tx: PrismaClient | Prisma.TransactionClient,
  ): Promise<ApplyBalanceChangeResult> => {
    if (externalRef && !skipExternalRefCheck) {
      const existing = await tx.transaction.findUnique({ where: { externalRef } });
      if (existing) {
        return { newBalanceCents: existing.balanceAfterCents, alreadyApplied: true };
      }
    }

    // Use the caller-supplied user row when available — saves a
    // round-trip inside the SERIALIZABLE block. Falls back to a fresh
    // read otherwise.
    const user =
      preloadedUser ??
      (await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, cashBalance: true, isBanned: true, banReason: true },
      }));
    if (!user) throw new UserNotFoundError(userId);
    if (user.isBanned) throw new UserBannedError(userId, user.banReason);

    const balanceBefore = user.cashBalance;
    const balanceAfter = balanceBefore + amountCents;

    if (amountCents < 0n) {
      const debit = -amountCents;
      if (allowNegative) {
        // Refund path: the cash may have been spent already, so we
        // unconditionally decrement and let the balance go negative.
        // The banned check above still applies — refund-into-banned
        // throws before we reach this branch.
        await tx.user.update({
          where: { id: userId },
          data: { cashBalance: { decrement: debit } },
        });
      } else {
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
