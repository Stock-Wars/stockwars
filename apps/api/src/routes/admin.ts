import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';
import { MergeAccountsError, mergeAccounts } from '../services/account-merge.js';
import {
  NotAdminError,
  listModLog,
  listRecentCommentsForMod,
  setCommentBan,
} from '../services/mod.js';

const BanBody = z.object({
  until: z.string().datetime().nullable(),
  reason: z.string().min(1).max(280).optional(),
});

const ModListQuery = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  q: z.string().max(200).optional(),
});

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/admin/users/:userId/comment-ban', async (req, reply) => {
    const admin = requireUser(req);
    const { userId } = req.params as { userId: string };
    const parsed = BanBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      return await setCommentBan({
        adminId: admin.id,
        isAdmin: admin.isAdmin,
        targetUserId: userId,
        until: parsed.data.until ? new Date(parsed.data.until) : null,
        reason: parsed.data.reason ?? null,
      });
    } catch (err) {
      if (err instanceof NotAdminError) {
        reply.code(403).send({ error: 'not_admin' });
        return reply;
      }
      throw err;
    }
  });

  app.get('/api/admin/comments', async (req, reply) => {
    const admin = requireUser(req);
    // Phase 6 follow-up: watchers get read access to admin lists.
    // Pass `isAdmin: true` to the service so its NotAdminError check
    // is bypassed for read-only flows; the route layer is the new
    // authority for admin/watcher gating.
    if (!admin.isAdmin && !admin.isWatcher) {
      reply.code(403).send({ error: 'admin_only' });
      return reply;
    }
    const parsed = ModListQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      return await listRecentCommentsForMod({
        isAdmin: true,
        cursor: parsed.data.cursor ?? null,
        limit: parsed.data.limit,
        q: parsed.data.q ?? null,
      });
    } catch (err) {
      if (err instanceof NotAdminError) {
        reply.code(403).send({ error: 'not_admin' });
        return reply;
      }
      throw err;
    }
  });

  app.get('/api/admin/mod-log', async (req, reply) => {
    const admin = requireUser(req);
    if (!admin.isAdmin && !admin.isWatcher) {
      reply.code(403).send({ error: 'admin_only' });
      return reply;
    }
    const parsed = ModListQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const rows = await listModLog({ isAdmin: true, limit: parsed.data.limit });
      return { rows };
    } catch (err) {
      if (err instanceof NotAdminError) {
        reply.code(403).send({ error: 'not_admin' });
        return reply;
      }
      throw err;
    }
  });

  // Phase 5 follow-up: merge an orphaned guest's data into a
  // claimed account. Used to recover users who lost their balance
  // to the pre-fix `/sign-up` flow that orphaned guest rows. Admin
  // only — and the merge service itself is idempotent on
  // (sourceUserId, targetUserId), so re-running this with the same
  // pair is safe.
  app.post('/api/admin/merge-accounts', async (req, reply) => {
    const admin = requireUser(req);
    if (!admin.isAdmin) {
      reply.code(403).send({ error: 'not_admin' });
      return reply;
    }
    const parsed = MergeAccountsBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await mergeAccounts({
        sourceUserId: parsed.data.sourceUserId,
        targetUserId: parsed.data.targetUserId,
      });
      return result;
    } catch (err) {
      if (err instanceof MergeAccountsError) {
        // 409 Conflict reads better than 400 here — the request body
        // is well-formed, the conflict is in the application state
        // (source already merged, source = target, target banned).
        reply.code(err.code === 'same_user' ? 400 : 409).send({
          error: err.code,
          message: err.message,
        });
        return reply;
      }
      throw err;
    }
  });
}

const MergeAccountsBody = z.object({
  sourceUserId: z.string().min(1).max(64),
  targetUserId: z.string().min(1).max(64),
});
