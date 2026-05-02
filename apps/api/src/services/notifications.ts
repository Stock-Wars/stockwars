import type { NotificationKind, Prisma, ReactionType } from '@stockwars/db';
import { prisma } from '../lib/prisma.js';
import { weekStart } from '../lib/time-buckets.js';

const PREVIEW_MAX_CHARS = 80;
const REACTION_DEBOUNCE_MS = 60_000;
/**
 * Comment-on-stock notifications fan out to holders. Cap to prevent
 * the bell from exploding on big stocks. Real fanout strategy
 * (queue → batched delivery) is Phase 8.
 *
 * TODO: real fanout strategy at 10k holders.
 */
const HELD_STOCK_FANOUT_CAP = 200;

/**
 * Per-recipient preference gate. Looks up the master switch +
 * per-kind flag in one query and returns true iff the recipient
 * wants this notification kind. The notification services call this
 * BEFORE inserting so opt-outs never see a row in their bell at all.
 *
 * Reading inside the same Prisma.TransactionClient as the source
 * write guarantees we read the row-version that any concurrent
 * settings update would conflict-resolve against.
 */
async function recipientWantsKind(
  tx: Prisma.TransactionClient,
  recipientUserId: string,
  kind: NotificationKind,
): Promise<boolean> {
  const u = await tx.user.findUnique({
    where: { id: recipientUserId },
    select: {
      notificationsEnabled: true,
      notifyCommentsOnHeldStock: true,
      notifyRepliesToYourComment: true,
      notifyReactionsOnYourComment: true,
      notifyBuysOfYourStock: true,
      notifySellsOfYourStock: true,
      notifyLeaderboardAppearances: true,
      notifyLikesOnYourStock: true,
      notifyReferralPayouts: true,
    },
  });
  if (!u || !u.notificationsEnabled) return false;
  switch (kind) {
    case 'COMMENT_ON_HELD_STOCK':
      return u.notifyCommentsOnHeldStock;
    case 'REPLY_TO_YOUR_COMMENT':
      return u.notifyRepliesToYourComment;
    case 'REACTION_ON_YOUR_COMMENT':
      return u.notifyReactionsOnYourComment;
    case 'BUY_ON_YOUR_STOCK':
      return u.notifyBuysOfYourStock;
    case 'SELL_ON_YOUR_STOCK':
      return u.notifySellsOfYourStock;
    case 'LEADERBOARD_RANK_TRADER':
    case 'LEADERBOARD_RANK_CREATOR':
    case 'LEADERBOARD_RANK_STOCK':
      return u.notifyLeaderboardAppearances;
    case 'LIKE_ON_YOUR_STOCK':
      return u.notifyLikesOnYourStock;
    case 'REFERRAL_PAID':
      return u.notifyReferralPayouts;
  }
}

function trimPreview(body: string): string {
  if (body.length <= PREVIEW_MAX_CHARS) return body;
  return `${body.slice(0, PREVIEW_MAX_CHARS - 1)}…`;
}

export type NotificationCreateBase = {
  userId: string;
  stockId?: string | null;
  stockTicker?: string | null;
  commentId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  preview?: string | null;
  reactionType?: ReactionType | null;
};

export type PendingNotification = { recipientUserId: string; notification: NotificationDTO };

/**
 * Fan-out a top-level comment to every holder of the stock (excluding
 * the commenter), capped at HELD_STOCK_FANOUT_CAP by share count.
 * Called inside the same transaction as the Comment.create so
 * notifications never go missing. Returns the created rows so the
 * caller can broadcast them on the /notifications namespace AFTER
 * the transaction commits.
 */
export async function notifyCommentOnHeldStock(
  tx: Prisma.TransactionClient,
  args: {
    commentId: string;
    stockId: string;
    stockTicker: string;
    actorId: string;
    actorName: string;
    preview: string;
  },
): Promise<PendingNotification[]> {
  const holders = await tx.holding.findMany({
    where: { stockId: args.stockId, shares: { gt: 0n }, NOT: { userId: args.actorId } },
    orderBy: { shares: 'desc' },
    take: HELD_STOCK_FANOUT_CAP,
    select: { userId: true },
  });
  if (holders.length === 0) return [];
  // Filter the holder list down to those who haven't muted this kind.
  // One bulk query — cheaper than per-holder lookups and still scoped
  // to the just-fetched set so it's tens, not the whole user table.
  const optedIn = await tx.user.findMany({
    where: {
      id: { in: holders.map((h) => h.userId) },
      notificationsEnabled: true,
      notifyCommentsOnHeldStock: true,
    },
    select: { id: true },
  });
  if (optedIn.length === 0) return [];
  const trimmed = trimPreview(args.preview);
  // createMany returns count, not rows. To broadcast we need ids, so
  // do a follow-up findMany scoped to the just-inserted set
  // (commentId + recipient set is unique via the createMany payload).
  await tx.notification.createMany({
    data: optedIn.map((u) => ({
      userId: u.id,
      kind: 'COMMENT_ON_HELD_STOCK' as NotificationKind,
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      commentId: args.commentId,
      actorId: args.actorId,
      actorName: args.actorName,
      preview: trimmed,
    })),
    skipDuplicates: true,
  });
  const created = await tx.notification.findMany({
    where: {
      kind: 'COMMENT_ON_HELD_STOCK',
      commentId: args.commentId,
      userId: { in: optedIn.map((u) => u.id) },
    },
  });
  return created.map((n) => ({ recipientUserId: n.userId, notification: toDTO(n) }));
}

/**
 * Notify the parent comment's author of a new reply. No-op when the
 * reply author IS the parent author (no self-notif).
 */
export async function notifyReplyToYourComment(
  tx: Prisma.TransactionClient,
  args: {
    parentCommentId: string;
    parentAuthorId: string;
    replyId: string;
    replyAuthorId: string;
    replyAuthorName: string;
    stockId: string;
    stockTicker: string;
    preview: string;
  },
): Promise<PendingNotification[]> {
  if (args.parentAuthorId === args.replyAuthorId) return [];
  if (!(await recipientWantsKind(tx, args.parentAuthorId, 'REPLY_TO_YOUR_COMMENT'))) return [];
  const created = await tx.notification.create({
    data: {
      userId: args.parentAuthorId,
      kind: 'REPLY_TO_YOUR_COMMENT',
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      commentId: args.replyId,
      actorId: args.replyAuthorId,
      actorName: args.replyAuthorName,
      preview: trimPreview(args.preview),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Notify the comment author of a new reaction. No-op when the
 * reactor IS the author. Debounced: if a REACTION_ON_YOUR_COMMENT
 * for the same commentId was created within the last
 * REACTION_DEBOUNCE_MS, update that row's actor + reactionType +
 * createdAt instead of inserting a new one. Stops the bell from
 * exploding when a comment goes viral.
 */
export async function notifyReactionOnYourComment(
  tx: Prisma.TransactionClient,
  args: {
    commentId: string;
    commentAuthorId: string;
    reactorId: string;
    reactorName: string;
    reactionType: ReactionType;
    stockId: string;
    stockTicker: string;
    preview: string;
  },
): Promise<PendingNotification[]> {
  if (args.commentAuthorId === args.reactorId) return [];
  if (!(await recipientWantsKind(tx, args.commentAuthorId, 'REACTION_ON_YOUR_COMMENT'))) return [];
  const since = new Date(Date.now() - REACTION_DEBOUNCE_MS);
  const recent = await tx.notification.findFirst({
    where: {
      userId: args.commentAuthorId,
      kind: 'REACTION_ON_YOUR_COMMENT',
      commentId: args.commentId,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const trimmed = trimPreview(args.preview);
  if (recent) {
    const updated = await tx.notification.update({
      where: { id: recent.id },
      data: {
        actorId: args.reactorId,
        actorName: args.reactorName,
        reactionType: args.reactionType,
        createdAt: new Date(),
      },
    });
    return [{ recipientUserId: updated.userId, notification: toDTO(updated) }];
  }
  const created = await tx.notification.create({
    data: {
      userId: args.commentAuthorId,
      kind: 'REACTION_ON_YOUR_COMMENT',
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      commentId: args.commentId,
      actorId: args.reactorId,
      actorName: args.reactorName,
      reactionType: args.reactionType,
      preview: trimmed,
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

export type LeaderboardRankKind =
  | 'LEADERBOARD_RANK_TRADER'
  | 'LEADERBOARD_RANK_CREATOR'
  | 'LEADERBOARD_RANK_STOCK';

/**
 * Notify a user that they (or one of their stocks) appeared in the
 * top 10 of a leaderboard. Three kinds:
 *   - LEADERBOARD_RANK_TRADER   → goes to the user themselves
 *   - LEADERBOARD_RANK_CREATOR  → goes to the user themselves
 *   - LEADERBOARD_RANK_STOCK    → goes to the stock's creator
 *
 * Deduped per (recipient, kind, current week) — at most one
 * notification per kind per recipient per week. Without this dedup
 * the leaderboard read path would fire a notification on every
 * 60-second cache miss for the same person at the same rank.
 *
 * Honors `notifyLeaderboardAppearances` pref (master switch
 * applies as usual).
 */
export async function notifyLeaderboardRank(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    kind: LeaderboardRankKind;
    rank: number;
    /** "this week" / "all time" — surfaces in the preview. */
    periodLabel: string;
    /** Stock context, only set for LEADERBOARD_RANK_STOCK. */
    stockId?: string;
    stockTicker?: string;
    /** Pre-formatted human-readable line shown in the bell. */
    preview: string;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, args.kind))) return [];

  // Dedup window: per (recipient, kind, week, stockId). One notification
  // per kind per week — but we UPDATE the preview when the dedup fires
  // so the rank text stays in sync as the leaderboard reorders. Without
  // this update, a notification fired at rank 8 stayed at "#8" even
  // after the user climbed to #7 (off-by-N feel reported by users).
  const since = weekStart();
  const trimmed = trimPreview(args.preview);
  const existing = await tx.notification.findFirst({
    where: {
      userId: args.recipientUserId,
      kind: args.kind,
      ...(args.stockId ? { stockId: args.stockId } : {}),
      createdAt: { gte: since },
    },
    select: { id: true, preview: true },
  });
  if (existing) {
    if (existing.preview !== trimmed) {
      await tx.notification.update({
        where: { id: existing.id },
        data: { preview: trimmed },
      });
    }
    // Don't broadcast — the bell already has this row; the next refetch
    // (or page navigation) will pick up the updated preview without
    // toasting a duplicate.
    return [];
  }

  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: args.kind,
      stockId: args.stockId ?? null,
      stockTicker: args.stockTicker ?? null,
      preview: trimmed,
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Notify the stock creator of a like on their stock. Two layers
 * of dedup:
 *
 *   1. PER-ACTOR uniqueness (forever). If we've EVER fired a
 *      LIKE_ON_YOUR_STOCK from this specific liker on this
 *      specific stock, skip — no matter how long ago. An
 *      unlike-then-relike by the same user must not surface a
 *      second notification (the original is already in the bell;
 *      duplicating it would be misleading spam).
 *
 *   2. CROSS-ACTOR debounce window (REACTION_DEBOUNCE_MS). If a
 *      DIFFERENT user liked recently, update that recent row's
 *      actor + timestamp instead of inserting a new row. Keeps
 *      a viral stock from filling the bell with one row per
 *      liker.
 *
 * Self-likes (creator likes own stock) and muted preferences
 * also short-circuit before any DB write.
 */
export async function notifyLikeOnYourStock(
  tx: Prisma.TransactionClient,
  args: {
    creatorUserId: string;
    likerUserId: string;
    likerName: string;
    stockId: string;
    stockTicker: string;
    stockDisplayName: string;
  },
): Promise<PendingNotification[]> {
  if (args.creatorUserId === args.likerUserId) return [];
  if (!(await recipientWantsKind(tx, args.creatorUserId, 'LIKE_ON_YOUR_STOCK'))) return [];

  // Layer 1: per-actor lifetime uniqueness. Match on actorId so
  // we ignore notifications from other lykers when judging
  // whether THIS liker has already been surfaced.
  const everFired = await tx.notification.findFirst({
    where: {
      userId: args.creatorUserId,
      kind: 'LIKE_ON_YOUR_STOCK',
      stockId: args.stockId,
      actorId: args.likerUserId,
    },
    select: { id: true },
  });
  if (everFired) return [];

  // Layer 2: short cross-actor debounce. If a different user
  // already prompted a notification within the window, fold this
  // like into that row.
  const since = new Date(Date.now() - REACTION_DEBOUNCE_MS);
  const recent = await tx.notification.findFirst({
    where: {
      userId: args.creatorUserId,
      kind: 'LIKE_ON_YOUR_STOCK',
      stockId: args.stockId,
      createdAt: { gte: since },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  const preview = `@${args.likerName} liked ${args.stockDisplayName}`;
  if (recent) {
    const updated = await tx.notification.update({
      where: { id: recent.id },
      data: {
        actorId: args.likerUserId,
        actorName: args.likerName,
        preview: trimPreview(preview),
        createdAt: new Date(),
      },
    });
    return [{ recipientUserId: updated.userId, notification: toDTO(updated) }];
  }
  const created = await tx.notification.create({
    data: {
      userId: args.creatorUserId,
      kind: 'LIKE_ON_YOUR_STOCK',
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      actorId: args.likerUserId,
      actorName: args.likerName,
      preview: trimPreview(preview),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Notify the stock creator of a buy or sell on their stock. No-op
 * when the trader IS the creator (own-stock trades self-notify
 * spam) and when the creator has muted the relevant kind.
 *
 * `preview` carries a short human-readable line ("@alice bought
 * $12.50 of $TICK") so the bell list can render without a follow-up
 * fetch.
 */
export async function notifyTradeOnYourStock(
  tx: Prisma.TransactionClient,
  args: {
    creatorUserId: string;
    traderUserId: string;
    traderName: string;
    stockId: string;
    stockTicker: string;
    type: 'BUY' | 'SELL';
    preview: string;
  },
): Promise<PendingNotification[]> {
  if (args.creatorUserId === args.traderUserId) return [];
  const kind: NotificationKind = args.type === 'BUY' ? 'BUY_ON_YOUR_STOCK' : 'SELL_ON_YOUR_STOCK';
  if (!(await recipientWantsKind(tx, args.creatorUserId, kind))) return [];
  const created = await tx.notification.create({
    data: {
      userId: args.creatorUserId,
      kind,
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      actorId: args.traderUserId,
      actorName: args.traderName,
      preview: trimPreview(args.preview),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 5: notify the referrer when their referred user lands their
 * first trade and the deferred bonus pays out. Called from inside
 * `maybePayReferralBonus()` AFTER both balance changes commit so the
 * bell row is consistent with the audit log.
 *
 * Idempotency: matches the `(recipientUserId, kind, actorId)` triple.
 * The actor is the referred user — they only complete a first trade
 * once, but this guard means a second call (e.g. replay of an earlier
 * test seed) would no-op cleanly.
 *
 * Returns the pending row so the trade service can broadcast on the
 * /notifications namespace AFTER the trade transaction commits.
 */
export async function notifyReferralPayout(
  tx: Prisma.TransactionClient,
  args: {
    referrerUserId: string;
    referredUserId: string;
    referredUserName: string;
    bonusCents: bigint;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.referrerUserId, 'REFERRAL_PAID'))) return [];
  const everFired = await tx.notification.findFirst({
    where: {
      userId: args.referrerUserId,
      kind: 'REFERRAL_PAID',
      actorId: args.referredUserId,
    },
    select: { id: true },
  });
  if (everFired) return [];
  const dollars = formatCentsForBell(args.bonusCents);
  const created = await tx.notification.create({
    data: {
      userId: args.referrerUserId,
      kind: 'REFERRAL_PAID',
      actorId: args.referredUserId,
      actorName: args.referredUserName,
      preview: trimPreview(
        `@${args.referredUserName} joined using your link — you both got +${dollars}`,
      ),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Tiny inline cents → "$X" used in the referral bell preview. Matches
 * `formatDollars` (compact off, integer cents only — referral payout
 * is always a clean whole number).
 */
function formatCentsForBell(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}

export type NotificationDTO = {
  id: string;
  kind: NotificationKind;
  stockId: string | null;
  stockTicker: string | null;
  commentId: string | null;
  actorId: string | null;
  actorName: string | null;
  preview: string | null;
  reactionType: ReactionType | null;
  readAt: string | null;
  createdAt: string;
};

export async function listNotifications(args: {
  userId: string;
  cursor: string | null;
  limit: number;
}): Promise<{ notifications: NotificationDTO[]; nextCursor: string | null; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId: args.userId,
        ...(args.cursor ? { id: { lt: args.cursor } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: args.limit + 1,
    }),
    prisma.notification.count({ where: { userId: args.userId, readAt: null } }),
  ]);
  const hasMore = rows.length > args.limit;
  const page = hasMore ? rows.slice(0, args.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
  return {
    notifications: page.map(toDTO),
    nextCursor,
    unreadCount,
  };
}

/**
 * Hard-delete a single notification, scoped to the requesting
 * user. The userId predicate in WHERE means a malicious caller
 * passing somebody else's notification id deletes nothing rather
 * than leaking row existence.
 */
export async function deleteNotification(args: {
  userId: string;
  id: string;
}): Promise<{ deleted: number }> {
  const result = await prisma.notification.deleteMany({
    where: { userId: args.userId, id: args.id },
  });
  return { deleted: result.count };
}

/** Hard-delete every notification for the requesting user. */
export async function clearAllNotifications(args: {
  userId: string;
}): Promise<{ deleted: number }> {
  const result = await prisma.notification.deleteMany({
    where: { userId: args.userId },
  });
  return { deleted: result.count };
}

export async function markRead(args: {
  userId: string;
  ids: string[] | 'all';
}): Promise<{ updated: number }> {
  const now = new Date();
  if (args.ids === 'all') {
    const result = await prisma.notification.updateMany({
      where: { userId: args.userId, readAt: null },
      data: { readAt: now },
    });
    return { updated: result.count };
  }
  if (args.ids.length === 0) return { updated: 0 };
  const result = await prisma.notification.updateMany({
    where: { userId: args.userId, id: { in: args.ids }, readAt: null },
    data: { readAt: now },
  });
  return { updated: result.count };
}

function toDTO(n: {
  id: string;
  kind: NotificationKind;
  stockId: string | null;
  stockTicker: string | null;
  commentId: string | null;
  actorId: string | null;
  actorName: string | null;
  preview: string | null;
  reactionType: ReactionType | null;
  readAt: Date | null;
  createdAt: Date;
}): NotificationDTO {
  return {
    id: n.id,
    kind: n.kind,
    stockId: n.stockId,
    stockTicker: n.stockTicker,
    commentId: n.commentId,
    actorId: n.actorId,
    actorName: n.actorName,
    preview: n.preview,
    reactionType: n.reactionType,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}
