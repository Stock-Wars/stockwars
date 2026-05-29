import type { Prisma } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { prisma } from '../lib/prisma.js';

/**
 * Phase 5 follow-up: forensic account merge.
 *
 * Use case: a guest who already had stocks + trades + balance hit
 * the broken pre-fix `/sign-up` flow and ended up with a brand-new
 * Postgres User row at $10k, while their original guest row was
 * orphaned in the DB. This service moves everything from the
 * orphan onto the new account in a single transaction, then marks
 * the orphan deleted.
 *
 * Idempotency: every merge writes a sentinel `Transaction` row with
 * `externalRef = claim_recover:<source>:<target>`. A second call
 * with the same pair short-circuits — no double-credit, no
 * double-transfer of (already-transferred) rows. The user
 * explicitly requested an idempotency test for this.
 *
 * Non-goals (deferred to a follow-up if needed):
 *   - Transferring `Transaction` audit rows. We leave the source's
 *     historical transactions on the source row so forensic queries
 *     can still see what happened on that row in real time. The
 *     merge itself is an ADMIN_ADJUSTMENT row on the target with
 *     metadata pointing back to the source.
 *   - Transferring `engagementMilestones`. The target's milestone
 *     state wins; the source's milestone JSON is dropped on the
 *     floor. (If we merged them we'd risk re-firing first-trade
 *     payouts etc.)
 */

export type MergeAccountsInput = {
  sourceUserId: string;
  targetUserId: string;
};

export type MergeTransferTally = {
  stocksCreated: number;
  trades: number;
  realizedPnl: number;
  comments: number;
  commentReactions: number;
  stockLikes: number;
  stockViews: number;
  notificationsAsRecipient: number;
  notificationsAsActor: number;
  holdingsTransferred: number;
  holdingsMerged: number;
  cashCreditedCents: string;
};

export type MergeAccountsResult = {
  /** True iff the (source, target) pair was already merged. The
   *  transferred counts are zero in that case — the prior merge's
   *  effects are already baked in. */
  alreadyApplied: boolean;
  transferred: MergeTransferTally;
};

export class MergeAccountsError extends Error {
  constructor(
    readonly code:
      | 'same_user'
      | 'source_not_found'
      | 'target_not_found'
      | 'source_already_merged'
      | 'target_banned',
    message: string,
  ) {
    super(message);
  }
}

const ZERO_TALLY: MergeTransferTally = {
  stocksCreated: 0,
  trades: 0,
  realizedPnl: 0,
  comments: 0,
  commentReactions: 0,
  stockLikes: 0,
  stockViews: 0,
  notificationsAsRecipient: 0,
  notificationsAsActor: 0,
  holdingsTransferred: 0,
  holdingsMerged: 0,
  cashCreditedCents: '0',
};

export function externalRefFor(sourceUserId: string, targetUserId: string): string {
  return `claim_recover:${sourceUserId}:${targetUserId}`;
}

export async function mergeAccounts(input: MergeAccountsInput): Promise<MergeAccountsResult> {
  if (input.sourceUserId === input.targetUserId) {
    throw new MergeAccountsError('same_user', 'sourceUserId and targetUserId must differ');
  }
  const externalRef = externalRefFor(input.sourceUserId, input.targetUserId);

  const result = await prisma.$transaction(
    async (tx) => {
      // 1. Idempotency: bail BEFORE any data motion if this exact
      // (source, target) merge already happened. Detected via the
      // sentinel ADMIN_ADJUSTMENT Transaction we always write at
      // the end of a successful merge. A unique index on
      // `Transaction.externalRef` keeps this check race-safe under
      // Serializable isolation.
      const existing = await tx.transaction.findUnique({ where: { externalRef } });
      if (existing) {
        return { alreadyApplied: true, transferred: ZERO_TALLY };
      }

      const source = await tx.user.findUnique({ where: { id: input.sourceUserId } });
      if (!source) {
        throw new MergeAccountsError('source_not_found', `source user ${input.sourceUserId}`);
      }
      const target = await tx.user.findUnique({ where: { id: input.targetUserId } });
      if (!target) {
        throw new MergeAccountsError('target_not_found', `target user ${input.targetUserId}`);
      }
      if (target.isBanned) {
        // Crediting a banned account is a footgun — a malicious admin
        // could shovel cash through this path. Refuse loudly.
        throw new MergeAccountsError('target_banned', `target user ${target.id} is banned`);
      }
      if (source.banReason?.startsWith('merged_into:')) {
        // Source has already been merged elsewhere — this isn't quite
        // the same as our externalRef short-circuit (different
        // target). Treat as a no-op so admin retries don't error,
        // but make the result honest about the prior merge.
        throw new MergeAccountsError(
          'source_already_merged',
          `source user ${source.id} was already merged: ${source.banReason}`,
        );
      }

      // 2. Reassign every model that's keyed on a userId. Models with
      // a per-user unique constraint (Holding, StockLike, StockView,
      // CommentReaction) can't naive-bulk-update — they need a
      // per-row merge step to avoid violating the constraint.

      const stocksCreated = await tx.stock.updateMany({
        where: { creatorId: source.id },
        data: { creatorId: target.id },
      });
      const trades = await tx.trade.updateMany({
        where: { userId: source.id },
        data: { userId: target.id },
      });
      const realizedPnl = await tx.realizedPnl.updateMany({
        where: { userId: source.id },
        data: { userId: target.id },
      });
      const comments = await tx.comment.updateMany({
        where: { userId: source.id },
        data: { userId: target.id },
      });
      const notificationsAsRecipient = await tx.notification.updateMany({
        where: { userId: source.id },
        data: { userId: target.id },
      });
      const notificationsAsActor = await tx.notification.updateMany({
        where: { actorId: source.id },
        data: { actorId: target.id },
      });

      const perUser = await mergePerUserUniqueRows(tx, source.id, target.id);

      // 3. SET target.cashBalance := source.cashBalance. This is the
      // "preserve guest progress" semantic the user explicitly
      // wants: signing up after trading should land you at the
      // exact balance you had as a guest, not at guest + $10k. The
      // delta we credit (signed) is `source - target`, which:
      //   - is positive when the guest had more than the new
      //     account's $10k starting bonus → credit
      //   - is negative when the guest had less → debit
      //   - is zero when they happen to match → still write the
      //     sentinel Transaction so a re-merge dedupes
      //
      // We bypass applyBalanceChange because (a) that helper refuses
      // negative deltas larger than current balance, which we
      // legitimately need here, and (b) we hold the Serializable
      // transaction lock so the guarded-update concurrency dance
      // applyBalanceChange does isn't load-bearing for us.
      const sourceBalance = source.cashBalance;
      const balanceDelta = sourceBalance - target.cashBalance;
      await tx.user.update({
        where: { id: target.id },
        data: { cashBalance: sourceBalance },
      });
      await tx.transaction.create({
        data: {
          userId: target.id,
          amountCents: balanceDelta,
          balanceBeforeCents: target.cashBalance,
          balanceAfterCents: sourceBalance,
          reason: 'ADMIN_ADJUSTMENT',
          externalRef,
          metadata: {
            mergedFromUserId: source.id,
            mergedFromUsername: source.username,
            mergedFromBalanceCents: sourceBalance.toString(),
            replacedTargetBalanceCents: target.cashBalance.toString(),
          },
        },
      });

      // 4. Zero the source balance so a follow-up bug can't re-credit.
      await tx.user.update({
        where: { id: source.id },
        data: { cashBalance: 0n },
      });

      // 5. Transfer continuity fields. The guest may have built up a
      // streak / claim cooldown / first-session timestamp before
      // claiming the account; resetting those would feel like a
      // punishment for signing up. Take whichever value preserves
      // more progress per field:
      //
      //   - streakDays: max (longer streak survives)
      //   - lastDailyClaimAt: max (most recent claim wins so the
      //     cooldown stays honored — if guest claimed 5 minutes
      //     ago, the new account shouldn't be able to immediately
      //     claim again)
      //   - firstSessionAt: min (preserves the original join time)
      //   - lastSessionAt: max
      //
      // engagementMilestones (a Json bag) is intentionally NOT
      // merged: re-firing first-trade payouts would double-credit
      // the referral bonus. Target's milestone state wins.
      // Move the referral edge too: if the guest was referred by
      // someone, the referrer's `/refer` page should now point at
      // the live (claimed) account, not the soft-deleted source row.
      // Only set on target if target doesn't already have its own
      // referrer — we never want to silently overwrite an existing
      // referredByUserId on the target.
      const referredByToTransfer =
        source.referredByUserId && !target.referredByUserId ? source.referredByUserId : null;
      await tx.user.update({
        where: { id: target.id },
        data: {
          streakDays: source.streakDays > target.streakDays ? source.streakDays : target.streakDays,
          lastDailyClaimAt: pickLatest(source.lastDailyClaimAt, target.lastDailyClaimAt),
          firstSessionAt: pickEarliest(source.firstSessionAt, target.firstSessionAt),
          lastSessionAt: pickLatest(source.lastSessionAt, target.lastSessionAt),
          ...(referredByToTransfer ? { referredByUserId: referredByToTransfer } : {}),
        },
      });

      // 6. Soft-delete the source. Free the email + username slots so
      // the user (or anyone else) can sign up with them again, and
      // mark the row clearly as merged so future admin tools can
      // identify it. Mirrors the existing self-delete shape from
      // routes/me.ts so other code paths don't need to special-case
      // merged rows separately from deleted rows. We also clear the
      // source's `referredByUserId` (transferred to target above) so
      // the referrer's list never double-counts a user across the
      // merge boundary.
      await tx.user.update({
        where: { id: source.id },
        data: {
          email: null,
          username: `deleted_${source.id}`,
          isDeleted: true,
          isBanned: true,
          banReason: `merged_into:${target.id}`,
          referredByUserId: null,
        },
      });

      return {
        alreadyApplied: false,
        transferred: {
          stocksCreated: stocksCreated.count,
          trades: trades.count,
          realizedPnl: realizedPnl.count,
          comments: comments.count,
          commentReactions: perUser.commentReactions,
          stockLikes: perUser.stockLikes,
          stockViews: perUser.stockViews,
          notificationsAsRecipient: notificationsAsRecipient.count,
          notificationsAsActor: notificationsAsActor.count,
          holdingsTransferred: perUser.holdingsTransferred,
          holdingsMerged: perUser.holdingsMerged,
          cashCreditedCents: sourceBalance.toString(),
        },
      };
    },
    { isolationLevel: 'Serializable' },
  );

  // Phase 6.5: an `account_claimed` event fires once per (source,
  // target) pair. The transaction's `alreadyApplied` short-circuit
  // means re-runs (admin retries, replay seeds) don't re-fire the
  // analytics event either.
  if (!result.alreadyApplied) {
    trackEvent({
      userId: input.targetUserId,
      event: 'account_claimed',
      properties: {
        had_referrer: result.transferred.cashCreditedCents !== '0',
        cash_credited_cents: result.transferred.cashCreditedCents,
        merged_from_user_id: input.sourceUserId,
        holdings_transferred: result.transferred.holdingsTransferred,
        holdings_merged: result.transferred.holdingsMerged,
      },
    });
  }
  return result;
}

/**
 * Reassign rows that have a per-user unique constraint, merging
 * when the target already has a row for the same logical key.
 * Holdings, StockLike, StockView, CommentReaction.
 *
 * For Holding the merge sums shares + cost — a user who held N
 * shares on the source and M on the target ends up with N+M on
 * the target. For likes/views/reactions, "merge" is just dedup:
 * if both rows exist, keep target's, drop source's.
 */
async function mergePerUserUniqueRows(
  tx: Prisma.TransactionClient,
  sourceId: string,
  targetId: string,
): Promise<{
  holdingsTransferred: number;
  holdingsMerged: number;
  stockLikes: number;
  stockViews: number;
  commentReactions: number;
}> {
  let transferred = 0;
  let merged = 0;
  let stockLikes = 0;
  let stockViews = 0;
  let commentReactions = 0;

  const sourceHoldings = await tx.holding.findMany({ where: { userId: sourceId } });
  // Stock.holderCount is denormalized; when both sides held the same
  // stock the target row absorbs source's shares but holderCount was
  // counted twice (once per holder) and needs to drop by 1. Track the
  // affected stockIds so we can decrement after the per-row loop.
  const stocksLosingDuplicateHolder: string[] = [];
  for (const h of sourceHoldings) {
    const existing = await tx.holding.findUnique({
      where: { userId_stockId: { userId: targetId, stockId: h.stockId } },
    });
    if (existing) {
      // Both sides held this stock — sum into the target row, drop
      // the source row. Cost basis + total cash spent both add
      // because they're cumulative-by-user; shares add because
      // they're the literal share count.
      await tx.holding.update({
        where: { id: existing.id },
        data: {
          shares: existing.shares + h.shares,
          totalCashSpentCents: existing.totalCashSpentCents + h.totalCashSpentCents,
          costBasisCents: existing.costBasisCents + h.costBasisCents,
        },
      });
      await tx.holding.delete({ where: { id: h.id } });
      stocksLosingDuplicateHolder.push(h.stockId);
      merged++;
    } else {
      await tx.holding.update({
        where: { id: h.id },
        data: { userId: targetId },
      });
      transferred++;
    }
  }
  for (const stockId of stocksLosingDuplicateHolder) {
    await tx.stock.update({
      where: { id: stockId },
      data: { holderCount: { decrement: 1 } },
    });
  }

  // Stock likes: per-user unique on (userId, stockId).
  const sourceLikes = await tx.stockLike.findMany({ where: { userId: sourceId } });
  for (const like of sourceLikes) {
    const dup = await tx.stockLike.findUnique({
      where: { userId_stockId: { userId: targetId, stockId: like.stockId } },
    });
    if (dup) {
      await tx.stockLike.delete({ where: { id: like.id } });
      // Stock.likeCount was incremented twice (once per like) but
      // there's only one actual liker now — decrement.
      await tx.stock.update({
        where: { id: like.stockId },
        data: { likeCount: { decrement: 1 } },
      });
    } else {
      await tx.stockLike.update({ where: { id: like.id }, data: { userId: targetId } });
    }
    stockLikes++;
  }

  // Stock views: per-user unique on (userId, stockId). Same dedup
  // semantics as likes — we collapse into one viewer record.
  const sourceViews = await tx.stockView.findMany({ where: { userId: sourceId } });
  for (const view of sourceViews) {
    const dup = await tx.stockView.findUnique({
      where: { userId_stockId: { userId: targetId, stockId: view.stockId } },
    });
    if (dup) {
      await tx.stockView.delete({ where: { id: view.id } });
      await tx.stock.update({
        where: { id: view.stockId },
        data: { viewerCount: { decrement: 1 } },
      });
    } else {
      await tx.stockView.update({ where: { id: view.id }, data: { userId: targetId } });
    }
    stockViews++;
  }

  // Comment reactions: per-user unique on (commentId, userId). Drop
  // source's reaction when target already reacted to the same comment;
  // otherwise reassign.
  const sourceReactions = await tx.commentReaction.findMany({ where: { userId: sourceId } });
  for (const r of sourceReactions) {
    const dup = await tx.commentReaction.findUnique({
      where: { commentId_userId: { commentId: r.commentId, userId: targetId } },
    });
    if (dup) {
      await tx.commentReaction.delete({ where: { id: r.id } });
    } else {
      await tx.commentReaction.update({ where: { id: r.id }, data: { userId: targetId } });
    }
    commentReactions++;
  }

  return {
    holdingsTransferred: transferred,
    holdingsMerged: merged,
    stockLikes,
    stockViews,
    commentReactions,
  };
}

/** Return the more-recent of two nullable Dates. Used for fields
 *  where we want to preserve the most-recent value across a merge
 *  (lastDailyClaimAt, lastSessionAt). Both null → null. */
function pickLatest(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** Return the earlier of two nullable Dates. Used for fields where
 *  we want the original moment (firstSessionAt). Both null → null. */
function pickEarliest(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() <= b.getTime() ? a : b;
}
