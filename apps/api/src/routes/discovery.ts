import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../middleware/auth.js';
import { discoveryFeed } from '../services/discovery.js';

const FeedQuery = z.object({
  filter: z
    .enum([
      'trending',
      'top_gainers_24h',
      'top_losers_24h',
      'most_expensive',
      'newly_listed',
      'listed',
    ])
    .default('trending'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(256).optional(),
  // Free-text stock search. When non-empty, overrides `filter`.
  // Capped at 100 chars — anything bigger is almost certainly noise
  // and we don't want to spend a Prisma query on a 10KB string.
  q: z.string().max(100).optional(),
});

export async function discoveryRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/discovery/feed', async (req, reply) => {
    const user = requireUser(req);
    const parsed = FeedQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    return discoveryFeed({
      filter: parsed.data.filter,
      limit: parsed.data.limit,
      cursor: parsed.data.cursor ?? null,
      q: parsed.data.q ?? null,
      viewerUserId: user.id,
    });
  });
}
