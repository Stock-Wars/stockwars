import type { FastifyInstance } from 'fastify';
import { AlreadyClaimedError, UserBannedError, UserNotFoundError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { toMeUser } from '../lib/serialize.js';
import { requireUser } from '../middleware/auth.js';
import {
  recordClaimPromptDismissed,
  recordClaimPromptShown,
  recordSessionStart,
} from '../services/session.js';
import { claimDailyBonus } from '../services/streak.js';

export async function meRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/me', async (req) => {
    const user = requireUser(req);
    return { user: toMeUser(user) };
  });

  app.post('/api/me/session-start', async (req, reply) => {
    const user = requireUser(req);
    try {
      const { shouldShow } = await recordSessionStart(user.id);
      if (shouldShow) await recordClaimPromptShown(user.id);
      const fresh = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      return {
        shouldShowClaimPrompt: shouldShow,
        balanceCents: fresh.cashBalance.toString(),
        username: fresh.username,
        streakDays: fresh.streakDays,
      };
    } catch (err) {
      if (err instanceof UserNotFoundError) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      throw err;
    }
  });

  app.post('/api/me/dismiss-claim-prompt', async (req) => {
    const user = requireUser(req);
    await recordClaimPromptDismissed(user.id);
    return { ok: true };
  });

  app.post('/api/me/claim-streak', async (req, reply) => {
    const user = requireUser(req);
    try {
      const result = await claimDailyBonus(user.id);
      return {
        amountCents: result.amountCents.toString(),
        streakDays: result.streakDays,
        nextClaimAt: result.nextClaimAt.toISOString(),
        balanceCents: result.newBalanceCents.toString(),
      };
    } catch (err) {
      if (err instanceof AlreadyClaimedError) {
        reply.code(409).send({ error: 'already_claimed', nextClaimAt: err.nextClaimAt });
        return reply;
      }
      if (err instanceof UserBannedError) {
        reply.code(403).send({ error: 'banned' });
        return reply;
      }
      throw err;
    }
  });
}
