import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';
import { topClans, topCreators, topStocks, topTraders } from '../services/leaderboards.js';

const PeriodQuery = z.object({
  period: z.enum(['all_time', 'weekly']).default('all_time'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Stocks-only: also accepts direction (gainers | losers). */
const StocksQuery = PeriodQuery.extend({
  direction: z.enum(['gainers', 'losers']).default('gainers'),
});

const ClansQuery = z.object({
  sort: z.enum(['members', 'networth']).default('members'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export async function leaderboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/leaderboards/traders', async (req, reply) => {
    requireUser(req);
    const parsed = PeriodQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const rows = await topTraders(parsed.data);
    return { rows };
  });

  app.get('/api/leaderboards/creators', async (req, reply) => {
    requireUser(req);
    const parsed = PeriodQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const rows = await topCreators(parsed.data);
    return { rows };
  });

  app.get('/api/leaderboards/stocks', async (req, reply) => {
    requireUser(req);
    const parsed = StocksQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const rows = await topStocks(parsed.data);
    return { rows };
  });

  app.get('/api/leaderboards/clans', async (req, reply) => {
    requireUser(req);
    const parsed = ClansQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const rows = await topClans(parsed.data);
    return { rows };
  });
}
