import { prisma } from '../lib/prisma.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import { notifyLikeOnYourStock } from './notifications.js';

/**
 * Phase 4 follow-up — view + like service.
 *
 * Views are unique per user (one StockView row per user/stock).
 * The displayed "viewer count" is `Stock.viewerCount`, kept in
 * sync with the StockView row count inside the same transaction
 * so reads never need a COUNT(*).
 *
 * Likes are toggle-on/toggle-off. The same denormalization
 * pattern keeps `Stock.likeCount` in sync. First like by a given
 * user fires a bell notification to the stock creator; unliking
 * doesn't notify (negative actions stay silent — same principle
 * as the reactions service).
 */

export type RecordViewResult = {
  viewerCount: number;
  /** True iff this was the user's FIRST view of this stock. */
  firstView: boolean;
};

/**
 * Idempotent. First call inserts a StockView row + increments
 * the denormalized count. Subsequent calls just bump
 * `lastViewedAt` so the row stays "warm" for any future
 * "recently viewed by you" UI without inflating the count.
 */
export async function recordStockView(args: {
  userId: string;
  stockId: string;
}): Promise<RecordViewResult> {
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.stockView.findUnique({
      where: { userId_stockId: { userId: args.userId, stockId: args.stockId } },
      select: { id: true },
    });
    if (existing) {
      await tx.stockView.update({
        where: { id: existing.id },
        data: { lastViewedAt: new Date() },
      });
      const stock = await tx.stock.findUniqueOrThrow({
        where: { id: args.stockId },
        select: { viewerCount: true },
      });
      return { viewerCount: stock.viewerCount, firstView: false };
    }
    await tx.stockView.create({
      data: { userId: args.userId, stockId: args.stockId },
    });
    const updated = await tx.stock.update({
      where: { id: args.stockId },
      data: { viewerCount: { increment: 1 } },
      select: { viewerCount: true },
    });
    return { viewerCount: updated.viewerCount, firstView: true };
  });
  return result;
}

export type ToggleLikeResult = {
  liked: boolean;
  likeCount: number;
};

/**
 * Atomic like toggle. Returns the new state so the client can
 * update its UI without a separate refetch. Notifies the stock
 * creator on a new like (debounced inside the notification
 * helper). Unliking is silent.
 */
export async function toggleStockLike(args: {
  userId: string;
  userName: string;
  stockId: string;
}): Promise<ToggleLikeResult> {
  const { result, pending } = await prisma.$transaction(async (tx) => {
    const stock = await tx.stock.findUniqueOrThrow({
      where: { id: args.stockId },
      select: { id: true, ticker: true, displayName: true, creatorId: true },
    });
    const existing = await tx.stockLike.findUnique({
      where: { userId_stockId: { userId: args.userId, stockId: args.stockId } },
      select: { id: true },
    });
    if (existing) {
      // Unlike: drop the row and decrement. Floor the denorm at 0
      // defensively against any historical drift.
      await tx.stockLike.delete({ where: { id: existing.id } });
      const updated = await tx.stock.update({
        where: { id: args.stockId },
        data: { likeCount: { decrement: 1 } },
        select: { likeCount: true },
      });
      const safeCount = Math.max(0, updated.likeCount);
      return {
        result: { liked: false, likeCount: safeCount } as ToggleLikeResult,
        pending: [] as Awaited<ReturnType<typeof notifyLikeOnYourStock>>,
      };
    }
    await tx.stockLike.create({
      data: { userId: args.userId, stockId: args.stockId },
    });
    const updated = await tx.stock.update({
      where: { id: args.stockId },
      data: { likeCount: { increment: 1 } },
      select: { likeCount: true },
    });
    const pendingNotifications = await notifyLikeOnYourStock(tx, {
      creatorUserId: stock.creatorId,
      likerUserId: args.userId,
      likerName: args.userName,
      stockId: stock.id,
      stockTicker: stock.ticker,
      stockDisplayName: stock.displayName,
    });
    return {
      result: { liked: true, likeCount: updated.likeCount } as ToggleLikeResult,
      pending: pendingNotifications,
    };
  });
  for (const p of pending) broadcastNotificationNew(p.recipientUserId, p.notification);
  return result;
}
