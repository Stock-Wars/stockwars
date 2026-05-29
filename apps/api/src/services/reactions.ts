import type { Prisma, ReactionType } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { prisma } from '../lib/prisma.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import { assertNotCommentBanned } from './comments.js';
import { type PendingNotification, notifyReactionOnYourComment } from './notifications.js';

export type ReactionCounts = Record<ReactionType, number>;
export type ReactionUpdateResult = {
  commentId: string;
  stockId: string;
  counts: ReactionCounts;
  viewerReaction: ReactionType | null;
};

const ALL_TYPES: ReactionType[] = ['SEND', 'REKT', 'HOLD', 'PUMP', 'DUMP', 'BAG'];

function emptyCounts(): ReactionCounts {
  return { SEND: 0, REKT: 0, HOLD: 0, PUMP: 0, DUMP: 0, BAG: 0 };
}

/**
 * Set / replace / clear the viewer's reaction on a comment. The
 * unique (commentId, userId) constraint guarantees one row per pair;
 * we use upsert on the compound key so set+replace is one round trip.
 *
 * Idempotent: setting the same type twice is a no-op (no second
 * notification, no extra row).
 *
 * Triggers REACTION_ON_YOUR_COMMENT only when a NEW reaction is
 * added (or the type changes). Bare clears do NOT notify.
 */
export async function setReaction(args: {
  userId: string;
  userName: string;
  commentId: string;
  type: ReactionType | null;
}): Promise<ReactionUpdateResult> {
  const { result, pending } = await prisma.$transaction(async (tx) => {
    await assertNotCommentBanned(tx, args.userId);

    const comment = await tx.comment.findUnique({
      where: { id: args.commentId },
      select: {
        id: true,
        userId: true,
        body: true,
        deletedAt: true,
        stockId: true,
        stock: { select: { ticker: true } },
      },
    });
    if (!comment || comment.deletedAt !== null) {
      throw new Error('comment_not_found');
    }

    const existing = await tx.commentReaction.findUnique({
      where: { commentId_userId: { commentId: args.commentId, userId: args.userId } },
      select: { id: true, type: true },
    });

    let isNewOrChanged = false;

    if (args.type === null) {
      if (existing) {
        await tx.commentReaction.delete({ where: { id: existing.id } });
      }
    } else if (!existing) {
      await tx.commentReaction.create({
        data: { commentId: args.commentId, userId: args.userId, type: args.type },
      });
      isNewOrChanged = true;
    } else if (existing.type !== args.type) {
      await tx.commentReaction.update({
        where: { id: existing.id },
        data: { type: args.type },
      });
      isNewOrChanged = true;
    }
    // If existing.type === args.type → idempotent no-op.

    let pendingNotifications: PendingNotification[] = [];
    if (isNewOrChanged && args.type !== null) {
      pendingNotifications = await notifyReactionOnYourComment(tx, {
        commentId: comment.id,
        commentAuthorId: comment.userId,
        reactorId: args.userId,
        reactorName: args.userName,
        reactionType: args.type,
        stockId: comment.stockId,
        stockTicker: comment.stock.ticker,
        preview: comment.body,
      });
    }

    const counts = await loadCountsTx(tx, args.commentId);
    return {
      result: {
        commentId: comment.id,
        stockId: comment.stockId,
        counts,
        viewerReaction: args.type,
      },
      pending: pendingNotifications,
    };
  });
  for (const p of pending) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  trackEvent({
    userId: args.userId,
    event: args.type === null ? 'reaction_removed' : 'reaction_added',
    properties: {
      reaction_type: args.type,
      comment_id: args.commentId,
      stock_id: result.stockId,
    },
  });
  return result;
}

async function loadCountsTx(
  tx: Prisma.TransactionClient,
  commentId: string,
): Promise<ReactionCounts> {
  const grouped = await tx.commentReaction.groupBy({
    by: ['type'],
    where: { commentId },
    _count: { _all: true },
  });
  const counts = emptyCounts();
  for (const g of grouped) counts[g.type] = g._count._all;
  return counts;
}

/**
 * Read-only: load counts + the viewer's current reaction for a list
 * of comments in a single grouped query (no N+1 across comments). The
 * viewer's reaction comes from a single findMany filtered by userId.
 */
export async function loadReactionsForComments(args: {
  commentIds: string[];
  viewerId: string;
}): Promise<{
  counts: Map<string, ReactionCounts>;
  viewerByCommentId: Map<string, ReactionType>;
}> {
  if (args.commentIds.length === 0) {
    return { counts: new Map(), viewerByCommentId: new Map() };
  }
  const [grouped, viewerRows] = await Promise.all([
    prisma.commentReaction.groupBy({
      by: ['commentId', 'type'],
      where: { commentId: { in: args.commentIds } },
      _count: { _all: true },
    }),
    prisma.commentReaction.findMany({
      where: { commentId: { in: args.commentIds }, userId: args.viewerId },
      select: { commentId: true, type: true },
    }),
  ]);
  const counts = new Map<string, ReactionCounts>();
  for (const g of grouped) {
    let bucket = counts.get(g.commentId);
    if (!bucket) {
      bucket = emptyCounts();
      counts.set(g.commentId, bucket);
    }
    bucket[g.type] = g._count._all;
  }
  const viewerByCommentId = new Map<string, ReactionType>();
  for (const r of viewerRows) viewerByCommentId.set(r.commentId, r.type);
  return { counts, viewerByCommentId };
}

export { ALL_TYPES };
