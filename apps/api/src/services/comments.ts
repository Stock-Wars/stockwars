import { TOTAL_SUPPLY } from '@stockwars/config';
import type { PrestigeTier, Prisma, ReactionType } from '@stockwars/db';
import { Filter } from 'bad-words';
import { trackEvent } from '../lib/analytics.js';
import { prisma } from '../lib/prisma.js';
import { USER_COSMETICS_SELECT, toUserCosmetics } from '../lib/user-cosmetics.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import { hiddenUserIds } from './blocks.js';
import {
  type PendingNotification,
  notifyCommentOnHeldStock,
  notifyReplyToYourComment,
} from './notifications.js';
import { type ReactionCounts, loadReactionsForComments } from './reactions.js';

export type CommentHolderInfo = {
  isHolder: boolean;
  ownershipPercent: number | null;
};

export type CommentDTO = {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  user: {
    id: string;
    username: string;
    // Phase 7 follow-on: cosmetic + prestige plumbing on the comment
    // author so the bell + comment list can render styled handles
    // and equipped badge without a follow-up fetch.
    vipUsernameColor: string | null;
    vipUsernameGlow: boolean;
    vipBadgeIds: string[];
    prestigeBadges: PrestigeTier[];
    equippedBadge: PrestigeTier | null;
    effectiveBadge: PrestigeTier | null;
  };
  holderInfo: CommentHolderInfo;
  replyCount: number;
  reactions: ReactionCounts;
  viewerReaction: ReactionType | null;
};

export class CommentRateLimitedError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`Rate limited; retry in ${retryAfterMs}ms`);
  }
}

export class CommentProfanityError extends Error {
  constructor() {
    super('Comment rejected for profanity');
  }
}

export class CommentNotFoundError extends Error {
  constructor() {
    super('Comment not found');
  }
}

export class CommentNotOwnedError extends Error {
  constructor() {
    super('Caller does not own this comment');
  }
}

export class ReplyParentInvalidError extends Error {
  constructor(public readonly code: 'PARENT_NOT_FOUND' | 'REPLY_TO_REPLY' | 'PARENT_WRONG_STOCK') {
    super(code);
  }
}

export class CommentBannedError extends Error {
  constructor(public readonly until: Date) {
    super(`User banned from commenting until ${until.toISOString()}`);
  }
}

const RATE_LIMIT_WINDOW_MS = 5_000;
const RATE_LIMIT_MAP_CAP = 10_000;
const lastCommentByUser = new Map<string, number>();

function checkRateLimit(userId: string, now: number): void {
  const last = lastCommentByUser.get(userId);
  if (last !== undefined && now - last < RATE_LIMIT_WINDOW_MS) {
    throw new CommentRateLimitedError(RATE_LIMIT_WINDOW_MS - (now - last));
  }
}

function recordComment(userId: string, now: number): void {
  if (lastCommentByUser.size >= RATE_LIMIT_MAP_CAP) {
    const sortedByAge = [...lastCommentByUser.entries()].sort((a, b) => a[1] - b[1]);
    const halfwayIndex = Math.floor(sortedByAge.length / 2);
    for (let i = 0; i < halfwayIndex; i += 1) {
      const key = sortedByAge[i]?.[0];
      if (key !== undefined) lastCommentByUser.delete(key);
    }
  }
  lastCommentByUser.set(userId, now);
}

const profanityFilter = new Filter();

function checkProfanity(body: string): void {
  if (profanityFilter.isProfane(body)) throw new CommentProfanityError();
}

/**
 * Reads the User row inside the txn to check `commentBannedUntil`.
 * Throws when the ban window covers `now`. Used by every write entry
 * (create comment, create reply, set reaction).
 */
export async function assertNotCommentBanned(
  tx: Prisma.TransactionClient | typeof prisma,
  userId: string,
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { commentBannedUntil: true },
  });
  if (user?.commentBannedUntil && user.commentBannedUntil > new Date()) {
    throw new CommentBannedError(user.commentBannedUntil);
  }
}

async function loadHolderInfoForOne(userId: string, stockId: string): Promise<CommentHolderInfo> {
  const holding = await prisma.holding.findUnique({
    where: { userId_stockId: { userId, stockId } },
    select: { shares: true },
  });
  return computeHolderInfo(holding?.shares ?? 0n);
}

async function loadHolderInfoForMany(
  userIds: string[],
  stockId: string,
): Promise<Map<string, CommentHolderInfo>> {
  const holdings =
    userIds.length === 0
      ? []
      : await prisma.holding.findMany({
          where: { stockId, userId: { in: userIds } },
          select: { userId: true, shares: true },
        });
  const sharesByUser = new Map<string, bigint>();
  for (const h of holdings) sharesByUser.set(h.userId, h.shares);
  const out = new Map<string, CommentHolderInfo>();
  for (const userId of userIds) {
    out.set(userId, computeHolderInfo(sharesByUser.get(userId) ?? 0n));
  }
  return out;
}

function computeHolderInfo(shares: bigint): CommentHolderInfo {
  if (shares <= 0n) return { isHolder: false, ownershipPercent: null };
  const ownershipPercent = (Number(shares) / Number(TOTAL_SUPPLY)) * 100;
  return { isHolder: true, ownershipPercent };
}

export type CreateCommentResult = {
  comment: CommentDTO;
};

function normalizeBody(raw: string): string {
  return raw
    .trim()
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{9,}/g, ' '.repeat(8));
}

function emptyReactions(): ReactionCounts {
  return { SEND: 0, REKT: 0, HOLD: 0, PUMP: 0, DUMP: 0, BAG: 0 };
}

/**
 * Create a comment OR a reply. parentId === null → top-level (fans
 * out to holders). parentId set → must point at a top-level comment
 * on the same stock (no reply-to-reply, enforced here AND notifies
 * the parent author).
 */
export async function createComment(input: {
  userId: string;
  userName: string;
  stockId: string;
  body: string;
  parentId?: string | null;
}): Promise<CreateCommentResult> {
  const trimmed = normalizeBody(input.body);
  if (trimmed.length === 0 || trimmed.length > 240) {
    throw new Error('Comment body must be 1-240 characters after trim');
  }
  const now = Date.now();
  checkRateLimit(input.userId, now);
  checkProfanity(trimmed);

  const { created, pending } = await prisma.$transaction(async (tx) => {
    await assertNotCommentBanned(tx, input.userId);

    const stock = await tx.stock.findUnique({
      where: { id: input.stockId },
      select: { id: true, ticker: true, creatorId: true },
    });
    if (!stock) throw new Error('Stock not found');

    // Block enforcement — if either side has blocked the other, the
    // comment is rejected up front. Same 404 surface as the stock
    // detail route so we don't leak that the block exists.
    if (stock.creatorId !== input.userId) {
      const blocked = await tx.userBlock.findFirst({
        where: {
          OR: [
            { blockerId: input.userId, blockedId: stock.creatorId },
            { blockerId: stock.creatorId, blockedId: input.userId },
          ],
        },
        select: { id: true },
      });
      if (blocked) throw new Error('Stock not found');
    }

    let parent: {
      id: string;
      userId: string;
      stockId: string;
      parentId: string | null;
    } | null = null;
    if (input.parentId) {
      const found = await tx.comment.findUnique({
        where: { id: input.parentId },
        select: { id: true, userId: true, stockId: true, parentId: true, deletedAt: true },
      });
      if (!found || found.deletedAt !== null) {
        throw new ReplyParentInvalidError('PARENT_NOT_FOUND');
      }
      if (found.parentId !== null) throw new ReplyParentInvalidError('REPLY_TO_REPLY');
      if (found.stockId !== input.stockId) {
        throw new ReplyParentInvalidError('PARENT_WRONG_STOCK');
      }
      parent = found;
    }

    const createdRow = await tx.comment.create({
      data: {
        userId: input.userId,
        stockId: input.stockId,
        body: trimmed,
        parentId: parent?.id ?? null,
      },
      include: {
        user: {
          select: { id: true, username: true, ...USER_COSMETICS_SELECT },
        },
      },
    });

    let pendingNotifications: PendingNotification[];
    if (parent) {
      pendingNotifications = await notifyReplyToYourComment(tx, {
        parentCommentId: parent.id,
        parentAuthorId: parent.userId,
        replyId: createdRow.id,
        replyAuthorId: input.userId,
        replyAuthorName: input.userName,
        stockId: input.stockId,
        stockTicker: stock.ticker,
        preview: trimmed,
      });
    } else {
      pendingNotifications = await notifyCommentOnHeldStock(tx, {
        commentId: createdRow.id,
        stockId: input.stockId,
        stockTicker: stock.ticker,
        actorId: input.userId,
        actorName: input.userName,
        preview: trimmed,
      });
    }

    return { created: createdRow, pending: pendingNotifications };
  });

  recordComment(input.userId, now);

  // Broadcast notifications AFTER the transaction commits so listeners
  // never see a notification referring to a row that's not yet visible
  // to a separate read connection.
  for (const p of pending) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  trackEvent({
    userId: input.userId,
    event: 'comment_posted',
    properties: {
      stock_id: input.stockId,
      comment_id: created.id,
      parent_id: created.parentId,
      is_reply: created.parentId !== null,
      body_length: trimmed.length,
    },
  });

  // Use createdRow (`created` returned from txn) for the rest.
  const result = created;

  const holderInfo = await loadHolderInfoForOne(input.userId, input.stockId);
  return {
    comment: {
      id: result.id,
      body: result.body,
      createdAt: result.createdAt.toISOString(),
      parentId: result.parentId,
      user: {
        id: result.user.id,
        username: result.user.username,
        ...toUserCosmetics(result.user),
      },
      holderInfo,
      replyCount: 0,
      reactions: emptyReactions(),
      viewerReaction: null,
    },
  };
}

export async function listComments(input: {
  stockId: string;
  cursor: string | null;
  limit: number;
  /**
   * null → fetch top-level (parentId IS NULL) — default behavior.
   * string → fetch the replies for that parent.
   */
  parentId?: string | null;
  viewerId: string;
}): Promise<{ comments: CommentDTO[]; nextCursor: string | null }> {
  const stock = await prisma.stock.findUnique({
    where: { id: input.stockId },
    select: { id: true },
  });
  if (!stock) throw new Error('Stock not found');

  // Block enforcement — hide comments by anyone the viewer has
  // blocked, or anyone who has blocked the viewer. The list never
  // surfaces blocked authors at all (no "[hidden]" placeholder, per
  // the user spec).
  const hidden = await hiddenUserIds(input.viewerId);

  const where: Prisma.CommentWhereInput = {
    stockId: input.stockId,
    deletedAt: null,
    parentId: input.parentId ?? null,
    ...(input.cursor ? { createdAt: { lt: new Date(input.cursor) } } : {}),
    ...(hidden.size > 0 ? { userId: { notIn: Array.from(hidden) } } : {}),
  };

  const rows = await prisma.comment.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: input.limit + 1,
    include: {
      user: { select: { id: true, username: true, ...USER_COSMETICS_SELECT } },
      _count: { select: { replies: { where: { deletedAt: null } } } },
    },
  });
  const hasMore = rows.length > input.limit;
  const page = hasMore ? rows.slice(0, input.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.createdAt.toISOString() ?? null) : null;

  const userIds = Array.from(new Set(page.map((r) => r.userId)));
  const commentIds = page.map((r) => r.id);
  const [holderInfoMap, reactionsBundle] = await Promise.all([
    loadHolderInfoForMany(userIds, input.stockId),
    loadReactionsForComments({ commentIds, viewerId: input.viewerId }),
  ]);

  const comments: CommentDTO[] = page.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt.toISOString(),
    parentId: r.parentId,
    user: { id: r.user.id, username: r.user.username, ...toUserCosmetics(r.user) },
    holderInfo: holderInfoMap.get(r.userId) ?? { isHolder: false, ownershipPercent: null },
    replyCount: r._count.replies,
    reactions: reactionsBundle.counts.get(r.id) ?? emptyReactions(),
    viewerReaction: reactionsBundle.viewerByCommentId.get(r.id) ?? null,
  }));

  return { comments, nextCursor };
}

/**
 * Soft-delete one comment. Self-delete (existing behavior) OR
 * mod-delete when isAdmin is true. Cascading replies: when a
 * top-level comment is deleted, its replies are also soft-deleted so
 * the thread doesn't render orphaned replies. Notifications stay
 * intact (they carry denormalized payloads).
 */
export async function deleteComment(input: {
  userId: string;
  isAdmin: boolean;
  stockId: string;
  commentId: string;
  modReason?: string | null;
}): Promise<{ id: string; cascadeIds: string[]; wasMod: boolean }> {
  const existing = await prisma.comment.findUnique({
    where: { id: input.commentId },
    select: {
      id: true,
      userId: true,
      stockId: true,
      deletedAt: true,
      parentId: true,
    },
  });
  if (!existing || existing.deletedAt !== null || existing.stockId !== input.stockId) {
    throw new CommentNotFoundError();
  }
  const isOwner = existing.userId === input.userId;
  const wasMod = !isOwner && input.isAdmin;
  if (!isOwner && !input.isAdmin) throw new CommentNotOwnedError();

  const cascadeIds: string[] = [];
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.comment.update({
      where: { id: input.commentId },
      data: { deletedAt: now },
    });
    // Cascade soft-delete replies when the deleted comment is itself
    // a top-level (parentId === null). Reply rows themselves can't
    // have replies (one-level rule), so this is one query.
    if (existing.parentId === null) {
      const replies = await tx.comment.findMany({
        where: { parentId: existing.id, deletedAt: null },
        select: { id: true },
      });
      if (replies.length > 0) {
        await tx.comment.updateMany({
          where: { parentId: existing.id, deletedAt: null },
          data: { deletedAt: now },
        });
        cascadeIds.push(...replies.map((r) => r.id));
      }
    }
    if (wasMod) {
      await tx.modLog.create({
        data: {
          adminId: input.userId,
          action: 'delete_comment',
          targetId: input.commentId,
          reason: input.modReason ?? null,
        },
      });
    }
  });
  return { id: input.commentId, cascadeIds, wasMod };
}
