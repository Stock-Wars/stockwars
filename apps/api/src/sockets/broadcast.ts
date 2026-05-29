import { LISTING_THRESHOLD_CENTS, marketCapCents, priceCents } from '@stockwars/config';
import type { Stock } from '@stockwars/db';
import { prisma } from '../lib/prisma.js';
import type { CommentDTO } from '../services/comments.js';
import type { NotificationDTO } from '../services/notifications.js';
import type { ReactionCounts } from '../services/reactions.js';
import { getIO } from './io.js';
import { roomForUser } from './notifications-namespace.js';
import { roomForStock } from './stocks-namespace.js';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export type StockUpdatePayload = {
  stockId: string;
  cashIn: string;
  sharesOut: string;
  priceCents: string;
  marketCapCents: string;
  /** 0-10000, basis points of LISTING_THRESHOLD_CENTS reached. */
  listingProgressBps: number;
  holderCount: number;
  volume24hCents: string;
  /**
   * cashIn high-water mark. Clients derive ATH price client-side via the same
   * priceCentiCents helper the server uses for sub-penny precision. Spec also
   * names `athPriceCents` (integer cents) for any consumer that doesn't want
   * to recompute, so we send both.
   */
  maxCashInCents: string;
  athPriceCents: string;
  /**
   * Integer-cents baseline from PriceHistory ~24h ago. `null` when the stock
   * is younger than 24h — clients render "since launch" instead of "24h" in
   * that case.
   */
  priceCents24hAgo: string | null;
  latestTrade: {
    id: string;
    userId: string;
    username: string;
    side: 'BUY' | 'SELL';
    totalCents: string;
    timestamp: string;
  };
};

function listingProgressBps(cashIn: bigint): number {
  if (cashIn <= 0n) return 0;
  if (cashIn >= LISTING_THRESHOLD_CENTS) return 10_000;
  // BigInt-safe: scale by 10_000 first, then divide.
  return Number((cashIn * 10_000n) / LISTING_THRESHOLD_CENTS);
}

export type BroadcastTradeInput = {
  stock: Stock;
  trade: {
    id: string;
    type: 'BUY' | 'SELL';
    totalCents: bigint;
    createdAt: Date;
  };
  user: {
    id: string;
    username: string;
  };
};

/**
 * Look up the oldest PriceHistory row at least 24h old. Returns null when
 * the stock itself is younger than 24h, so the client knows to render
 * "since launch" instead of "24h". Index `[stockId, timestamp DESC]` makes
 * this a single-row index scan.
 */
async function load24hBaseline(stock: Stock): Promise<bigint | null> {
  if (Date.now() - stock.createdAt.getTime() < TWENTY_FOUR_HOURS_MS) return null;
  const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);
  const row = await prisma.priceHistory.findFirst({
    where: { stockId: stock.id, timestamp: { lte: since } },
    orderBy: { timestamp: 'desc' },
    select: { priceCents: true },
  });
  return row?.priceCents ?? null;
}

/**
 * Emit a `stock:updated` event to every client in `stock:<stockId>`. Called
 * after the trade transaction commits. The 24h baseline lookup is one extra
 * indexed query per trade — cheap, and we'd rather pay it once on the
 * server than have every connected client fan out parallel /stocks/:id
 * refetches just to read a baseline.
 *
 * Silently no-ops if the io singleton hasn't been initialized (tests, scripts).
 */
export async function broadcastStockUpdate(input: BroadcastTradeInput): Promise<void> {
  const io = getIO();
  if (!io) return;

  const { stock, trade, user } = input;
  const baseline = await load24hBaseline(stock);
  const payload: StockUpdatePayload = {
    stockId: stock.id,
    cashIn: stock.cashIn.toString(),
    sharesOut: stock.sharesOut.toString(),
    priceCents: priceCents(stock.cashIn, stock.sharesOut).toString(),
    marketCapCents: marketCapCents(stock.cashIn, stock.sharesOut).toString(),
    listingProgressBps: listingProgressBps(stock.cashIn),
    holderCount: stock.holderCount,
    volume24hCents: stock.volume24hCents.toString(),
    maxCashInCents: stock.maxCashInCents.toString(),
    athPriceCents: priceCents(stock.maxCashInCents, 0n).toString(),
    priceCents24hAgo: baseline?.toString() ?? null,
    latestTrade: {
      id: trade.id,
      userId: user.id,
      username: user.username,
      side: trade.type,
      totalCents: trade.totalCents.toString(),
      timestamp: trade.createdAt.toISOString(),
    },
  };

  io.of('/stocks').to(roomForStock(stock.id)).emit('stock:updated', payload);
}

/**
 * Broadcast a newly-created comment to every client subscribed to the
 * stock's room. Payload mirrors the API response so the client can
 * render without an extra fetch. Silently no-ops when the io
 * singleton hasn't been initialized (tests, scripts).
 */
export function broadcastCommentNew(stockId: string, comment: CommentDTO): void {
  const io = getIO();
  if (!io) return;
  io.of('/stocks').to(roomForStock(stockId)).emit('comment:new', { stockId, comment });
}

/**
 * Broadcast a comment soft-delete. `cascadeIds` carries any replies
 * that were soft-deleted as a side effect (top-level delete cascades
 * to its replies); listeners drop all of them from their local list.
 */
export function broadcastCommentDeleted(
  stockId: string,
  commentId: string,
  cascadeIds: string[] = [],
): void {
  const io = getIO();
  if (!io) return;
  io.of('/stocks').to(roomForStock(stockId)).emit('comment:deleted', {
    stockId,
    id: commentId,
    cascadeIds,
  });
}

/**
 * Reaction change → all viewers of the stock get the new totals.
 * Per spec: payload carries shared totals only; per-viewer
 * `viewerReacted` is computed client-side from the local
 * `myReactions` map, sidestepping the per-socket fanout problem.
 */
export function broadcastReactionChanged(
  stockId: string,
  commentId: string,
  counts: ReactionCounts,
): void {
  const io = getIO();
  if (!io) return;
  io.of('/stocks')
    .to(roomForStock(stockId))
    .emit('reaction:changed', { stockId, commentId, counts });
}

/**
 * Push a fresh notification to the recipient's user-scoped room on
 * the /notifications namespace. Recipient is targeted via room name
 * `user:<userId>` joined at handshake time. Silently no-ops when the
 * io singleton hasn't been initialized.
 */
export function broadcastNotificationNew(
  recipientUserId: string,
  notification: NotificationDTO,
): void {
  const io = getIO();
  if (!io) return;
  io.of('/notifications')
    .to(roomForUser(recipientUserId))
    .emit('notification:new', { notification });
}

/**
 * Push a chat message (USER or SYSTEM_*) into the clan room so every
 * subscribed member's UI updates without polling. Called from the
 * clan-chat service after a USER post and from the clans service
 * inside the join/leave/kick/disband transactions.
 *
 * Imported indirectly via `ClanMessageDTO` from the chat service to
 * avoid a circular import between sockets and services. We keep the
 * payload as `unknown` here and trust the caller.
 */
export function broadcastClanMessageNew(clanId: string, message: unknown): void {
  const io = getIO();
  if (!io) return;
  io.of('/clan-chat').to(`clan:${clanId}`).emit('clan-message:new', { message });
}
