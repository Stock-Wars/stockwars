import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';

const ShareLogBody = z.object({
  context: z.enum(['stock', 'profile', 'trade_win', 'leaderboard']),
  contextId: z.string().min(1).max(128),
  target: z.enum([
    'native',
    'imessage',
    'discord',
    'twitter',
    'tiktok',
    'snapchat',
    'whatsapp',
    'telegram',
    'reddit',
    'copy',
  ]),
});

/**
 * Phase 5: server-side share-event log. The client also fires a
 * PostHog event, but ad-blockers eat ~30% of those — this endpoint
 * gives us a ground-truth count of which content actually gets
 * shared and where, even when client analytics are blocked.
 *
 * For now it just emits a structured log line; a dedicated
 * `ShareEvent` table can come later if we need on-device retention
 * (filterable by user, context, target) without grepping logs.
 * Keeping it log-only avoids a Prisma migration whose only consumer
 * would be an analytics query that hasn't been written yet.
 */
export async function shareRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/shares/log', async (req, reply) => {
    const user = requireUser(req);
    const parsed = ShareLogBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    req.log.info(
      {
        event: 'share',
        userId: user.id,
        context: parsed.data.context,
        contextId: parsed.data.contextId,
        target: parsed.data.target,
      },
      'share_event',
    );
    return { ok: true as const };
  });
}
