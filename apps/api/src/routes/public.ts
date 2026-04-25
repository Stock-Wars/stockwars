import type { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma.js';

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  // Public profile lookup. Returns 404 for missing or banned users so SEO
  // bots don't index dead pages.
  app.get<{ Params: { username: string } }>('/api/public/users/:username', async (req, reply) => {
    const { username } = req.params;
    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        accountClaimedAt: true,
        createdAt: true,
        isBanned: true,
      },
    });
    if (!user || user.isBanned) {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }
    return {
      username: user.username,
      claimed: user.accountClaimedAt !== null,
      joinedAt: user.createdAt.toISOString(),
      // Stats are placeholders until trading lands.
      stats: { stocksCreated: 0, tradesMade: 0 },
    };
  });
}
