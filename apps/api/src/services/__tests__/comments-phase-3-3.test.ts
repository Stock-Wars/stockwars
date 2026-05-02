import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import {
  CommentBannedError,
  ReplyParentInvalidError,
  createComment,
  deleteComment,
} from '../comments.js';
import { setCommentBan } from '../mod.js';
import { setReaction } from '../reactions.js';
import { createStock } from '../stocks.js';
import { uniqueReferralCode, uniqueSuffix } from './_helpers.js';

const PREFIX = 'test_comments_3_3_';

async function makeUser(opts: { isAdmin?: boolean } = {}) {
  return prisma.user.create({
    data: {
      username: `${PREFIX}${uniqueSuffix()}`.slice(0, 30),
      referralCode: uniqueReferralCode(),
      cashBalance: STARTING_BALANCE_CENTS * 100n,
      isAdmin: opts.isAdmin ?? false,
    },
  });
}

function uniqueTicker(): string {
  return `T${uniqueSuffix()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)}`;
}

async function cleanup() {
  await prisma.notification.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.commentReaction.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.comment.deleteMany({
    where: { user: { username: { startsWith: PREFIX } } },
  });
  await prisma.modLog.deleteMany({});
  await prisma.priceHistory.deleteMany({
    where: { stock: { creator: { username: { startsWith: PREFIX } } } },
  });
  await prisma.trade.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.holding.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.transaction.deleteMany({ where: { user: { username: { startsWith: PREFIX } } } });
  await prisma.stock.deleteMany({ where: { creator: { username: { startsWith: PREFIX } } } });
  await prisma.user.deleteMany({ where: { username: { startsWith: PREFIX } } });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

async function setupStockAndAuthor() {
  const author = await makeUser();
  const stock = await createStock({
    userId: author.id,
    ticker: uniqueTicker(),
    displayName: 'Phase 3.3 test stock',
  });
  return { author, stock: stock.stock };
}

/**
 * Comment service rate limiter is process-global. Reset by waiting
 * out the 5s window OR by patching with a fresh user per test (we do
 * the latter — every test creates new users).
 */

describe('Phase 3.3 — replies', () => {
  it('reply with parentId pointing at another reply → REPLY_TO_REPLY', async () => {
    const { author, stock } = await setupStockAndAuthor();
    // Distinct users for every write — the comments service has a
    // process-global 5s/user rate limit that two writes from the same
    // author back-to-back would trip.
    const replier = await makeUser();
    const nestedReplier = await makeUser();
    const top = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'top-level',
    });
    const reply = await createComment({
      userId: replier.id,
      userName: replier.username,
      stockId: stock.id,
      body: 'reply 1',
      parentId: top.comment.id,
    });
    const tryNested = createComment({
      userId: nestedReplier.id,
      userName: nestedReplier.username,
      stockId: stock.id,
      body: 'reply to reply',
      parentId: reply.comment.id,
    });
    await expect(tryNested).rejects.toBeInstanceOf(ReplyParentInvalidError);
    try {
      await tryNested;
    } catch (err) {
      expect((err as ReplyParentInvalidError).code).toBe('REPLY_TO_REPLY');
    }
  });

  it('reply with parentId from a different stock → PARENT_WRONG_STOCK', async () => {
    const { author, stock } = await setupStockAndAuthor();
    // Use a distinct creator for stock B — createStock has a 10min
    // per-user cooldown that would block author creating a 2nd stock
    // in the same test.
    const otherCreator = await makeUser();
    const otherStock = await createStock({
      userId: otherCreator.id,
      ticker: uniqueTicker(),
      displayName: 'Other stock',
    });
    const top = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'top on stock A',
    });
    const replier = await makeUser();
    const tryWrongStock = createComment({
      userId: replier.id,
      userName: replier.username,
      stockId: otherStock.stock.id,
      body: 'reply on stock B referencing A',
      parentId: top.comment.id,
    });
    await expect(tryWrongStock).rejects.toBeInstanceOf(ReplyParentInvalidError);
  });
});

describe('Phase 3.3 — reactions', () => {
  it('idempotent: same type twice produces a single row', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const reactor = await makeUser();
    const c = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'reactable',
    });
    await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: 'PUMP',
    });
    await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: 'PUMP',
    });
    const rows = await prisma.commentReaction.findMany({
      where: { commentId: c.comment.id, userId: reactor.id },
    });
    expect(rows.length).toBe(1);
  });

  it('replacement: switching type updates the existing row', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const reactor = await makeUser();
    const c = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'switchable',
    });
    await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: 'PUMP',
    });
    const switched = await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: 'DUMP',
    });
    expect(switched.viewerReaction).toBe('DUMP');
    expect(switched.counts.PUMP).toBe(0);
    expect(switched.counts.DUMP).toBe(1);
    const rows = await prisma.commentReaction.findMany({
      where: { commentId: c.comment.id, userId: reactor.id },
    });
    expect(rows.length).toBe(1);
    expect(rows[0]?.type).toBe('DUMP');
  });

  it('null clears the reaction', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const reactor = await makeUser();
    const c = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'clearable',
    });
    await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: 'BAG',
    });
    const cleared = await setReaction({
      userId: reactor.id,
      userName: reactor.username,
      commentId: c.comment.id,
      type: null,
    });
    expect(cleared.viewerReaction).toBe(null);
    expect(cleared.counts.BAG).toBe(0);
    const rows = await prisma.commentReaction.findMany({
      where: { commentId: c.comment.id, userId: reactor.id },
    });
    expect(rows.length).toBe(0);
  });
});

describe('Phase 3.3 — notification debounce', () => {
  it('many reactions on one comment in the debounce window → 1 row', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const c = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'going viral',
    });
    // Generate 6 distinct reactors to avoid the unique (commentId,
    // userId) constraint short-circuiting the debounce we're trying
    // to test.
    for (let i = 0; i < 6; i += 1) {
      const reactor = await makeUser();
      await setReaction({
        userId: reactor.id,
        userName: reactor.username,
        commentId: c.comment.id,
        type: i % 2 === 0 ? 'SEND' : 'PUMP',
      });
    }
    const notifs = await prisma.notification.findMany({
      where: {
        userId: author.id,
        kind: 'REACTION_ON_YOUR_COMMENT',
        commentId: c.comment.id,
      },
    });
    expect(notifs.length).toBe(1);
  });
});

describe('Phase 3.3 — mod actions', () => {
  it('admin delete soft-deletes the comment + cascades to its replies + writes a ModLog', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const admin = await makeUser({ isAdmin: true });
    const replier = await makeUser();
    const top = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'parent',
    });
    const reply = await createComment({
      userId: replier.id,
      userName: replier.username,
      stockId: stock.id,
      body: 'child',
      parentId: top.comment.id,
    });
    const result = await deleteComment({
      userId: admin.id,
      isAdmin: true,
      stockId: stock.id,
      commentId: top.comment.id,
      modReason: 'spam',
    });
    expect(result.wasMod).toBe(true);
    expect(result.cascadeIds).toEqual([reply.comment.id]);
    const parentRow = await prisma.comment.findUnique({ where: { id: top.comment.id } });
    const replyRow = await prisma.comment.findUnique({ where: { id: reply.comment.id } });
    expect(parentRow?.deletedAt).not.toBeNull();
    expect(replyRow?.deletedAt).not.toBeNull();
    const log = await prisma.modLog.findFirst({
      where: { adminId: admin.id, action: 'delete_comment', targetId: top.comment.id },
    });
    expect(log).not.toBeNull();
    expect(log?.reason).toBe('spam');
  });

  it('comment-ban blocks comments, replies, AND reactions during the ban window', async () => {
    const { author, stock } = await setupStockAndAuthor();
    const admin = await makeUser({ isAdmin: true });
    const target = await makeUser();
    const top = await createComment({
      userId: author.id,
      userName: author.username,
      stockId: stock.id,
      body: 'parent',
    });
    const ban = await setCommentBan({
      adminId: admin.id,
      isAdmin: true,
      targetUserId: target.id,
      until: new Date(Date.now() + 60_000),
    });
    expect(ban.commentBannedUntil).not.toBeNull();

    await expect(
      createComment({
        userId: target.id,
        userName: target.username,
        stockId: stock.id,
        body: 'banned comment',
      }),
    ).rejects.toBeInstanceOf(CommentBannedError);

    await expect(
      createComment({
        userId: target.id,
        userName: target.username,
        stockId: stock.id,
        body: 'banned reply',
        parentId: top.comment.id,
      }),
    ).rejects.toBeInstanceOf(CommentBannedError);

    await expect(
      setReaction({
        userId: target.id,
        userName: target.username,
        commentId: top.comment.id,
        type: 'SEND',
      }),
    ).rejects.toBeInstanceOf(CommentBannedError);
  });
});
