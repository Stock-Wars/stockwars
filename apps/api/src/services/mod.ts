import { prisma } from '../lib/prisma.js';

export class NotAdminError extends Error {
  constructor() {
    super('Caller is not an admin');
  }
}

/**
 * Set or clear `commentBannedUntil` on a user. `until = null` clears
 * the ban. The comments service reads this field on every write
 * entry (create comment, create reply, set reaction).
 */
export async function setCommentBan(args: {
  adminId: string;
  isAdmin: boolean;
  targetUserId: string;
  until: Date | null;
  reason?: string | null;
}): Promise<{ targetUserId: string; commentBannedUntil: string | null }> {
  if (!args.isAdmin) throw new NotAdminError();
  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: args.targetUserId },
      data: { commentBannedUntil: args.until },
      select: { id: true, commentBannedUntil: true },
    });
    await tx.modLog.create({
      data: {
        adminId: args.adminId,
        action: 'ban_user_commenting',
        targetId: args.targetUserId,
        reason: args.reason ?? (args.until === null ? 'cleared' : null),
      },
    });
    return user;
  });
  return {
    targetUserId: updated.id,
    commentBannedUntil: updated.commentBannedUntil
      ? updated.commentBannedUntil.toISOString()
      : null,
  };
}

export type ModLogEntry = {
  id: string;
  adminId: string;
  action: string;
  targetId: string;
  reason: string | null;
  createdAt: string;
};

export async function listModLog(args: {
  isAdmin: boolean;
  limit: number;
}): Promise<ModLogEntry[]> {
  if (!args.isAdmin) throw new NotAdminError();
  const rows = await prisma.modLog.findMany({
    orderBy: { createdAt: 'desc' },
    take: args.limit,
  });
  return rows.map((r) => ({
    id: r.id,
    adminId: r.adminId,
    action: r.action,
    targetId: r.targetId,
    reason: r.reason,
    createdAt: r.createdAt.toISOString(),
  }));
}

export type ModCommentRow = {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  stock: { id: string; ticker: string };
  user: { id: string; username: string; commentBannedUntil: string | null };
  deletedAt: string | null;
};

export async function listRecentCommentsForMod(args: {
  isAdmin: boolean;
  limit: number;
  cursor: string | null;
}): Promise<{ rows: ModCommentRow[]; nextCursor: string | null }> {
  if (!args.isAdmin) throw new NotAdminError();
  const where = args.cursor ? { id: { lt: args.cursor } } : {};
  const rows = await prisma.comment.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: args.limit + 1,
    include: {
      stock: { select: { id: true, ticker: true } },
      user: { select: { id: true, username: true, commentBannedUntil: true } },
    },
  });
  const hasMore = rows.length > args.limit;
  const page = hasMore ? rows.slice(0, args.limit) : rows;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
  return {
    rows: page.map((r) => ({
      id: r.id,
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      parentId: r.parentId,
      stock: { id: r.stock.id, ticker: r.stock.ticker },
      user: {
        id: r.user.id,
        username: r.user.username,
        commentBannedUntil: r.user.commentBannedUntil
          ? r.user.commentBannedUntil.toISOString()
          : null,
      },
      deletedAt: r.deletedAt ? r.deletedAt.toISOString() : null,
    })),
    nextCursor,
  };
}
