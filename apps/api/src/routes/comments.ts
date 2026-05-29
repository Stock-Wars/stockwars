import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';
import { requireNotBanned } from '../middleware/require-not-banned.js';
import {
  CommentBannedError,
  CommentNotFoundError,
  CommentNotOwnedError,
  CommentProfanityError,
  CommentRateLimitedError,
  ReplyParentInvalidError,
  createComment,
  deleteComment,
  listComments,
} from '../services/comments.js';
import { setReaction } from '../services/reactions.js';
import {
  broadcastCommentDeleted,
  broadcastCommentNew,
  broadcastReactionChanged,
} from '../sockets/broadcast.js';

const PostCommentBody = z.object({
  body: z.string().min(1).max(240),
  parentId: z.string().min(1).optional().nullable(),
});

const ListCommentsQuery = z.object({
  cursor: z.string().datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  parentId: z.string().min(1).optional(),
});

const ReactionBody = z.object({
  type: z.enum(['SEND', 'REKT', 'HOLD', 'PUMP', 'DUMP', 'BAG']).nullable(),
});

const DeleteQuery = z.object({
  reason: z.string().min(1).max(280).optional(),
});

export async function commentRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/stocks/:stockId/comments', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const parsed = PostCommentBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await createComment({
        userId: user.id,
        userName: user.username,
        stockId,
        body: parsed.data.body,
        parentId: parsed.data.parentId ?? null,
      });
      broadcastCommentNew(stockId, result.comment);
      return result;
    } catch (err) {
      if (err instanceof CommentRateLimitedError) {
        reply
          .code(429)
          .header('retry-after', Math.ceil(err.retryAfterMs / 1000))
          .send({
            error: 'rate_limited',
            retryAfterMs: err.retryAfterMs,
            message: 'Slow down — one comment every 5 seconds.',
          });
        return reply;
      }
      if (err instanceof CommentProfanityError) {
        reply.code(400).send({
          error: 'profanity_rejected',
          message: 'Try keeping it clean.',
        });
        return reply;
      }
      if (err instanceof CommentBannedError) {
        reply.code(403).send({
          error: 'comment_banned',
          until: err.until.toISOString(),
          message: 'You are temporarily banned from posting.',
        });
        return reply;
      }
      if (err instanceof ReplyParentInvalidError) {
        reply.code(400).send({
          error: err.code,
          message:
            err.code === 'REPLY_TO_REPLY'
              ? 'You can only reply to a top-level comment.'
              : err.code === 'PARENT_NOT_FOUND'
                ? 'The comment you replied to no longer exists.'
                : 'Reply must be on the same stock as its parent.',
        });
        return reply;
      }
      throw err;
    }
  });

  app.get('/api/stocks/:stockId/comments', async (req, reply) => {
    const viewer = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const parsed = ListCommentsQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    return listComments({
      stockId,
      cursor: parsed.data.cursor ?? null,
      limit: parsed.data.limit,
      parentId: parsed.data.parentId ?? null,
      viewerId: viewer.id,
    });
  });

  app.delete('/api/stocks/:stockId/comments/:commentId', async (req, reply) => {
    const user = requireUser(req);
    const { stockId, commentId } = req.params as { stockId: string; commentId: string };
    const parsedQuery = DeleteQuery.safeParse(req.query);
    const reason = parsedQuery.success ? (parsedQuery.data.reason ?? null) : null;
    try {
      const result = await deleteComment({
        userId: user.id,
        isAdmin: user.isAdmin,
        stockId,
        commentId,
        modReason: reason,
      });
      broadcastCommentDeleted(stockId, result.id, result.cascadeIds);
      return { id: result.id, cascadeIds: result.cascadeIds, wasMod: result.wasMod };
    } catch (err) {
      if (err instanceof CommentNotFoundError) {
        reply.code(404).send({ error: 'comment_not_found' });
        return reply;
      }
      if (err instanceof CommentNotOwnedError) {
        reply.code(403).send({ error: 'not_comment_owner' });
        return reply;
      }
      throw err;
    }
  });

  /**
   * PUT /api/comments/:commentId/reaction — set / replace / clear
   * the viewer's reaction. Body: { type: ReactionType | null }.
   * Returns the updated counts so the client can re-render.
   */
  app.put('/api/comments/:commentId/reaction', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { commentId } = req.params as { commentId: string };
    const parsed = ReactionBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await setReaction({
        userId: user.id,
        userName: user.username,
        commentId,
        type: parsed.data.type,
      });
      broadcastReactionChanged(result.stockId, result.commentId, result.counts);
      return {
        commentId: result.commentId,
        counts: result.counts,
        viewerReaction: result.viewerReaction,
      };
    } catch (err) {
      if (err instanceof CommentBannedError) {
        reply.code(403).send({
          error: 'comment_banned',
          until: err.until.toISOString(),
          message: 'You are temporarily banned from interacting.',
        });
        return reply;
      }
      if (err instanceof Error && err.message === 'comment_not_found') {
        reply.code(404).send({ error: 'comment_not_found' });
        return reply;
      }
      throw err;
    }
  });
}
