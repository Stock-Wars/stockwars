import { prisma } from '../lib/prisma.js';

/**
 * User-to-user block. Once a row exists, both directions are
 * enforced by the query helpers below — there's no "soft" or
 * one-way block. The blocker initiated the relationship and is the
 * only one who can unblock; the blocked user never sees the row in
 * any list.
 *
 * Blocks are symmetric in their VISIBILITY effect:
 *   - blockerOf(userId) → ids that blocked `userId` (so `userId`
 *     can't see them).
 *   - blockedBy(userId) → ids `userId` has blocked.
 *   - mutuallyHidden(userId) → union of the two (every account
 *     `userId` should never see).
 *
 * Callers cache the result per-request to avoid hitting Postgres on
 * every visibility check inside a paginated query.
 */

export class SelfBlockError extends Error {
  constructor() {
    super('Cannot block yourself');
    this.name = 'SelfBlockError';
  }
}

export class BlockNotFoundError extends Error {
  constructor() {
    super('Block does not exist');
    this.name = 'BlockNotFoundError';
  }
}

export async function blockUser(input: {
  blockerId: string;
  blockedId: string;
  reason?: string | null;
}): Promise<{ id: string }> {
  if (input.blockerId === input.blockedId) throw new SelfBlockError();
  // Upsert pattern: a re-block (after an unblock) flips the row
  // back on with a fresh `createdAt` and updated reason. The unique
  // index on (blockerId, blockedId) keeps this single-row.
  const row = await prisma.userBlock.upsert({
    where: {
      blockerId_blockedId: { blockerId: input.blockerId, blockedId: input.blockedId },
    },
    update: { reason: input.reason ?? null, createdAt: new Date() },
    create: {
      blockerId: input.blockerId,
      blockedId: input.blockedId,
      reason: input.reason ?? null,
    },
    select: { id: true },
  });
  return row;
}

export async function unblockUser(input: {
  blockerId: string;
  blockedId: string;
}): Promise<void> {
  const result = await prisma.userBlock.deleteMany({
    where: { blockerId: input.blockerId, blockedId: input.blockedId },
  });
  if (result.count === 0) throw new BlockNotFoundError();
}

/**
 * IDs that the viewer cannot see, in either direction:
 *   - users the viewer has blocked
 *   - users who have blocked the viewer
 *
 * Use this when fetching any list of content authored by someone
 * other than the viewer (discovery, leaderboards, profile lookups,
 * comment threads). Returns a Set for O(1) membership checks
 * downstream.
 */
export async function hiddenUserIds(viewerId: string): Promise<Set<string>> {
  const rows = await prisma.userBlock.findMany({
    where: { OR: [{ blockerId: viewerId }, { blockedId: viewerId }] },
    select: { blockerId: true, blockedId: true },
  });
  const set = new Set<string>();
  for (const r of rows) {
    if (r.blockerId !== viewerId) set.add(r.blockerId);
    if (r.blockedId !== viewerId) set.add(r.blockedId);
  }
  return set;
}

/**
 * True if either side of (a, b) has blocked the other. Cheap for a
 * single pair — use `hiddenUserIds` when filtering bulk lists.
 */
export async function areMutuallyHidden(a: string, b: string): Promise<boolean> {
  if (a === b) return false;
  const row = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
    select: { id: true },
  });
  return row !== null;
}

export async function listBlocksByBlocker(blockerId: string): Promise<
  Array<{
    id: string;
    blockedId: string;
    username: string;
    profileImageUrl: string | null;
    createdAt: string;
    reason: string | null;
  }>
> {
  const rows = await prisma.userBlock.findMany({
    where: { blockerId },
    orderBy: { createdAt: 'desc' },
    include: {
      blocked: { select: { id: true, username: true, profileImageUrl: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    blockedId: r.blocked.id,
    username: r.blocked.username,
    profileImageUrl: r.blocked.profileImageUrl,
    createdAt: r.createdAt.toISOString(),
    reason: r.reason,
  }));
}
