import type { NotificationKind, Prisma, PrismaClient, ReactionType } from '@stockwars/db';
import { prisma } from '../lib/prisma.js';
import { weekStart } from '../lib/time-buckets.js';

/**
 * Most notification helpers accept either an active
 * Prisma.TransactionClient (when the caller is composing
 * notifications with other writes under SERIALIZABLE) or a plain
 * PrismaClient (when the trade transaction has already committed and
 * we're running the bell-row write best-effort post-commit per
 * perf-findings.md #2). The two interfaces are structurally compatible
 * for the operations the helpers use.
 */
type NotifyClient = Prisma.TransactionClient | PrismaClient;

const PREVIEW_MAX_CHARS = 80;
// Admin-action notifications (strikes, force-delete refunds) carry a
// reason the user needs to read in full to understand what they're
// being told. Cap higher so a 200-char reason isn't ...'d off; the
// expandable bell row in the web app shows the full preview anyway.
const ADMIN_ACTION_PREVIEW_MAX_CHARS = 600;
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
  tx: NotifyClient,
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
      notifyAdminActions: true,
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
    case 'STOCK_FORCE_DELETED':
    case 'STRIKE_ISSUED':
    case 'STOCK_FORCE_RENAMED':
    case 'ROLE_CHANGED':
    case 'COMMENT_BANNED':
    case 'COMMENT_UNBANNED':
    case 'STRIKE_EXPIRED':
    case 'BALANCE_ADJUSTED':
      return u.notifyAdminActions;
    case 'PURCHASE_COMPLETED':
      // Transactional — the user explicitly initiated the payment, so
      // the bell row is shown unconditionally (the master kill-switch
      // still applies). Same defense-in-depth posture as receipt emails.
      return true;
    case 'BADGE_EARNED':
      // Achievement event — infrequent and high-signal. Always shown
      // (master kill-switch still respected). Includes Mythic
      // gain/loss notifications, which are the highest-value moments
      // in the badge ladder.
      return true;
  }
}

function trimPreview(body: string, max: number = PREVIEW_MAX_CHARS): string {
  if (body.length <= max) return body;
  return `${body.slice(0, max - 1)}…`;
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
  tx: NotifyClient,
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
 * Phase 6 follow-up: notify a user that a stock they were involved in
 * was force-deleted by an admin. ONE helper, called twice per
 * force-delete: once per holder (with their settled cash) and once
 * for the creator (only when their fee was refunded). The recipient's
 * role lives in the preview line; the bell row links to the stock so
 * the user can see the "removed" detail page.
 *
 * No de-dup — force-delete is a one-shot event per stock and we want
 * each refund to surface as its own bell row.
 */
export type ForceDeleteRefundRole = 'holder' | 'creator';

export async function notifyStockForceDeleted(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    role: ForceDeleteRefundRole;
    refundCents: bigint;
    stockId: string;
    stockTicker: string;
    stockDisplayName: string;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'STOCK_FORCE_DELETED'))) return [];
  const amount = formatCentsForBell(args.refundCents);
  const preview =
    args.role === 'creator'
      ? `Your $${args.stockTicker} was removed by a moderator — your creation fee (${amount}) was refunded`
      : `Your position in $${args.stockTicker} was settled at ${amount} — the stock was removed by a moderator`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'STOCK_FORCE_DELETED',
      stockId: args.stockId,
      stockTicker: args.stockTicker,
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6 follow-up: surface a strike issuance in the recipient's
 * bell. Server pre-formats the preview line based on level so the
 * bell row reads as plain English without the client knowing the
 * strike policy. Honors the `notifyAdminActions` user pref.
 *
 * The Strike-3 case is technically also a permanent ban — the user
 * will hit the ban overlay before they ever see this row. We still
 * insert it so the audit trail / bell history captures the moment.
 */
export async function notifyStrikeIssued(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    level: 1 | 2 | 3;
    reason: string;
    expiresAt: Date | null;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'STRIKE_ISSUED'))) return [];
  const expiresLine =
    args.level === 3
      ? 'Your account is permanently banned.'
      : args.level === 2 && args.expiresAt
        ? `You're banned from posting and trading until ${args.expiresAt.toLocaleString('en-US')}.`
        : 'Warning — no ban this time. Another strike triggers a 7-day suspension.';
  const preview = `Strike ${args.level} issued: ${args.reason}. ${expiresLine}`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'STRIKE_ISSUED',
      actorName: args.adminUsername,
      // Use the wider admin-action cap so the full admin-typed reason
      // survives. The bell's expandable row renders the full preview.
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6.6: comment-only ban applied. Surfaces in the recipient's
 * bell so they see the lockout reason + duration without having to
 * inspect HTTP error responses. Companion `notifyCommentUnbanned`
 * fires when an admin clears the ban OR when the timer expires.
 */
export async function notifyCommentBanned(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    until: Date | null;
    reason: string | null;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'COMMENT_BANNED'))) return [];
  const reasonLine = args.reason?.trim() ? ` Reason: ${args.reason.trim()}` : '';
  const expiryLine = args.until
    ? `You can't comment, reply, or react until ${args.until.toLocaleString('en-US')}.`
    : "You're permanently banned from commenting, replying, or reacting.";
  const preview = `${expiryLine}${reasonLine}`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'COMMENT_BANNED',
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6.6: comment-only ban lifted. Two firing paths:
 *   1. Admin manually clears the ban (Unban button) — `viaAdmin`
 *      true so the preview attributes the action.
 *   2. The `commentBannedUntil` timer expires — fired by the
 *      ban-expiration job; `viaAdmin` is false and the preview
 *      reads as a self-resolution.
 */
export async function notifyCommentUnbanned(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    viaAdmin: boolean;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'COMMENT_UNBANNED'))) return [];
  const preview = args.viaAdmin
    ? `A moderator${args.adminUsername ? ` (@${args.adminUsername})` : ''} cleared your comment ban. You can comment, reply, and react again.`
    : 'Your comment ban expired. You can comment, reply, and react again.';
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'COMMENT_UNBANNED',
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6.6: a Strike-2 (7-day) write-ban auto-expired. Fired by the
 * daily strike-expiration job after `activeBanUntil` is cleared on
 * the user row. Permanent (Strike-3) bans never reach this path —
 * they don't expire and can only be cleared by manual admin action.
 */
export async function notifyStrikeExpired(
  tx: Prisma.TransactionClient,
  args: { recipientUserId: string },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'STRIKE_EXPIRED'))) return [];
  const preview =
    'Your 7-day ban has lifted. You can post, trade, and react again. Stay safe out there.';
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'STRIKE_EXPIRED',
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Admin manually moved cash on/off a user (gift, refund, mistake-fix,
 * abuse remediation). The Transaction audit log already records every
 * balance change, but it lives behind a server-only surface — without
 * a bell row the recipient sees their balance jump with no
 * explanation. The preview formats the signed amount + admin reason
 * so the recipient understands what just happened.
 *
 * `amountCents` is the SIGNED delta the admin applied — positive for
 * credits, negative for debits.
 */
export async function notifyBalanceAdjusted(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    amountCents: bigint;
    reason: string;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'BALANCE_ADJUSTED'))) return [];
  // Render in dollars for the preview (cents are an internal unit).
  // Sign sits OUTSIDE the `$` so a debit reads as `-$5.00` rather
  // than `$-5.00`. Cents stay as 2 digits to match the rest of the
  // app's monetary formatting.
  const negative = args.amountCents < 0n;
  const abs = negative ? -args.amountCents : args.amountCents;
  const whole = abs / 100n;
  const fract = abs % 100n;
  const formatted = `${negative ? '-' : '+'}$${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fract.toString().padStart(2, '0')}`;
  const reasonLine = args.reason.trim() ? ` Reason: ${args.reason.trim()}` : '';
  const preview = `${formatted} adjustment.${reasonLine}`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'BALANCE_ADJUSTED',
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 7 follow-on: bell row for a completed Stripe purchase. Caller
 * fans out via broadcastNotificationNew after their transaction
 * commits — same pattern as the trade / comment notifiers.
 *
 * Three flavors:
 *   - 'pack'         → currency pack purchased; cashCents tells us how
 *                       much in-game cash arrived; cosmeticGranted is
 *                       optional badge id.
 *   - 'vip_started'  → first invoice paid on a fresh VIP sub.
 *   - 'vip_renewed'  → recurring VIP invoice. Quieter preview because
 *                       the user already knows what VIP is.
 *
 * The kind is unconditional (`recipientWantsKind` returns true) — the
 * user explicitly initiated the payment, so a silent bell would be
 * weirder than a noisy one.
 */
export async function notifyPurchaseCompleted(
  tx: Prisma.TransactionClient,
  args:
    | {
        kind: 'pack';
        recipientUserId: string;
        packLabel: string;
        cashCents: bigint;
        cosmeticGranted: string | null;
      }
    | {
        kind: 'vip_started';
        recipientUserId: string;
        plan: 'VIP_MONTHLY' | 'VIP_YEARLY';
        currentPeriodEnd: Date;
      }
    | {
        kind: 'vip_renewed';
        recipientUserId: string;
        plan: 'VIP_MONTHLY' | 'VIP_YEARLY';
        currentPeriodEnd: Date;
      },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'PURCHASE_COMPLETED'))) return [];

  let preview: string;
  if (args.kind === 'pack') {
    const whole = args.cashCents / 100n;
    const fract = args.cashCents % 100n;
    const formatted = `$${whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fract.toString().padStart(2, '0')}`;
    const cosmeticLine = args.cosmeticGranted
      ? ` Bonus: ${args.cosmeticGranted.replace(/_/g, ' ')}.`
      : '';
    preview = `${args.packLabel} — ${formatted} credited.${cosmeticLine}`;
  } else {
    const periodEnd = args.currentPeriodEnd.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    const planLabel = args.plan === 'VIP_YEARLY' ? 'VIP Yearly' : 'VIP Monthly';
    preview =
      args.kind === 'vip_started'
        ? `Welcome to ${planLabel}. Paid through ${periodEnd}.`
        : `${planLabel} renewed. Paid through ${periodEnd}.`;
  }

  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'PURCHASE_COMPLETED',
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

const TIER_LABELS: Record<string, string> = {
  BRONZE: 'Bronze',
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
  MYTHIC: 'Mythic',
};

const EARN_VIA_PHRASES: Record<string, string> = {
  PAID: 'via the paid path',
  GRIND: 'via the grind path',
  HYBRID: 'on both paths at once',
};

/**
 * Phase 7 follow-on: a prestige tier was just awarded. The preview
 * line names the tier + the earn path so the bell tells the user
 * the full story without them having to hover the badge.
 */
export async function notifyBadgeEarned(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    tier: string;
    earnedVia: string;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'BADGE_EARNED'))) return [];
  const tierLabel = TIER_LABELS[args.tier] ?? args.tier;
  const phrase = EARN_VIA_PHRASES[args.earnedVia] ?? '';
  const preview = phrase
    ? `Earned the ${tierLabel} badge ${phrase}.`
    : `Earned the ${tierLabel} badge.`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'BADGE_EARNED',
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * The Mythic badge transferred AWAY from this user. Punch-in-the-gut
 * notification — the goal is to drive them back to compete. Includes
 * the new holder's username so they know who to surpass.
 */
export async function notifyMythicLost(
  tx: Prisma.TransactionClient,
  args: { recipientUserId: string; newHolderUserId: string },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'BADGE_EARNED'))) return [];
  const newHolder = await tx.user.findUnique({
    where: { id: args.newHolderUserId },
    select: { username: true },
  });
  const newHolderText = newHolder ? `@${newHolder.username}` : 'someone';
  const preview = `${newHolderText} surpassed your net worth — you no longer hold the Mythic badge.`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'BADGE_EARNED',
      actorId: args.newHolderUserId,
      actorName: newHolder?.username ?? null,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * The Mythic badge was just earned by this user. If there was a
 * previous holder, name them — the rivalry framing is the point.
 */
export async function notifyMythicEarned(
  tx: Prisma.TransactionClient,
  args: { recipientUserId: string; previousHolderUserId: string | null },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'BADGE_EARNED'))) return [];
  let actorName: string | null = null;
  if (args.previousHolderUserId) {
    const prev = await tx.user.findUnique({
      where: { id: args.previousHolderUserId },
      select: { username: true },
    });
    actorName = prev?.username ?? null;
  }
  const preview = actorName
    ? `You're now the Mythic badge holder. Surpassed @${actorName}. Lose this if anyone passes you.`
    : `You're now the Mythic badge holder — the #1 trader on Stock Wars. Lose this if anyone passes you.`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'BADGE_EARNED',
      actorId: args.previousHolderUserId,
      actorName,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6 follow-up: notify the creator + every current holder when
 * an admin force-renames a stock. Holders need to know what their
 * position turned into; the creator needs to know their stock's
 * identity changed without their consent. Caller passes the recipient
 * id once per recipient — this helper formats the line and inserts
 * the row.
 */
export async function notifyStockForceRenamed(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    oldTicker: string;
    oldName: string;
    newTicker: string;
    newName: string;
    reason: string;
    stockId: string;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'STOCK_FORCE_RENAMED'))) return [];
  const preview = `$${args.oldTicker} ("${args.oldName}") was renamed to $${args.newTicker} ("${args.newName}") by a moderator. Reason: ${args.reason}`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'STOCK_FORCE_RENAMED',
      stockId: args.stockId,
      stockTicker: args.newTicker,
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
    },
  });
  return [{ recipientUserId: created.userId, notification: toDTO(created) }];
}

/**
 * Phase 6 follow-up: notify a user that their admin role changed.
 * Three transitions:
 *   - 'ADMIN'   → "Promoted to admin by @<admin>"
 *   - 'WATCHER' → "Promoted to watcher (read-only admin) by @<admin>"
 *   - 'NONE'    → "Removed your admin role by @<admin>"
 *
 * The bell's describe() function parses the preview prefix to render
 * a short headline; this preview is the italic detail line.
 *
 * Self-changes (admin promoting/demoting themselves) are still
 * notified — they're rare but the audit-trail bell row is useful
 * either way. Honors `notifyAdminActions`.
 */
export type AdminRoleChange = 'ADMIN' | 'WATCHER' | 'NONE';

export async function notifyRoleChanged(
  tx: Prisma.TransactionClient,
  args: {
    recipientUserId: string;
    role: AdminRoleChange;
    adminUsername: string | null;
  },
): Promise<PendingNotification[]> {
  if (!(await recipientWantsKind(tx, args.recipientUserId, 'ROLE_CHANGED'))) return [];
  const issuedBy = args.adminUsername ? ` by @${args.adminUsername}` : '';
  const preview =
    args.role === 'ADMIN'
      ? `Promoted to admin${issuedBy}. You can now perform every admin action.`
      : args.role === 'WATCHER'
        ? `Promoted to watcher${issuedBy}. You can read every admin page; writes will 403.`
        : `Removed your admin role${issuedBy}. Admin pages will no longer load for you.`;
  const created = await tx.notification.create({
    data: {
      userId: args.recipientUserId,
      kind: 'ROLE_CHANGED',
      actorName: args.adminUsername,
      preview: trimPreview(preview, ADMIN_ACTION_PREVIEW_MAX_CHARS),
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
