import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';
import { BadgeNotEarnedError, getMyBadgeProgress, setEquippedBadge } from '../services/badges.js';

/**
 * Phase 7 follow-on: prestige badge endpoints.
 *
 *   - GET /api/public/users/:username/badges  — public collection for
 *     any user. Used by the profile page + cross-user badge rows.
 *   - GET /api/public/badges/mythic           — public; current Mythic
 *     holder. Drives leaderboard / discovery highlight.
 *   - GET /api/me/badge-progress              — auth required; the
 *     requester's progress toward unearned tiers (powers
 *     <PrestigeShowcase /> on the profile page).
 *
 * The two public reads sit under `/api/public/` to opt into the auth
 * middleware bypass — that prefix is the project convention for
 * "no Clerk session needed, no PII returned."
 */
export async function badgeRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Params: { username: string } }>(
    '/api/public/users/:username/badges',
    async (req, reply) => {
      const { username } = req.params;
      const user = await prisma.user.findUnique({
        where: { username },
        select: { id: true },
      });
      if (!user) return reply.code(404).send({ error: 'not_found' });
      const rows = await prisma.userBadge.findMany({
        where: { userId: user.id },
        orderBy: { earnedAt: 'asc' },
        select: {
          tier: true,
          earnedVia: true,
          earnedAt: true,
          revokedAt: true,
        },
      });
      return reply.send({
        badges: rows.map((b) => ({
          tier: b.tier,
          earnedVia: b.earnedVia,
          earnedAt: b.earnedAt.toISOString(),
          revokedAt: b.revokedAt?.toISOString() ?? null,
        })),
      });
    },
  );

  app.get('/api/public/badges/mythic', async (_req, reply) => {
    const row = await prisma.userBadge.findFirst({
      where: { tier: 'MYTHIC', revokedAt: null },
      select: {
        userId: true,
        earnedAt: true,
        user: { select: { username: true } },
      },
    });
    if (!row) return reply.send({ holder: null });
    return reply.send({
      holder: {
        userId: row.userId,
        username: row.user.username,
        earnedAt: row.earnedAt.toISOString(),
      },
    });
  });

  app.get('/api/me/badge-progress', async (req) => {
    const user = requireUser(req);
    return getMyBadgeProgress(user.id);
  });

  // Equip / unequip the user's prestige badge. `tier: null` clears
  // the equip; the cross-user surfaces then auto-fall back to the
  // user's highest live tier via the server-derived `effectiveBadge`.
  // Validates ownership server-side — a user can't equip a tier they
  // don't actually have.
  const EquipBody = z
    .object({
      tier: z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC']).nullable(),
    })
    .strict();

  app.patch('/api/me/equipped-badge', async (req, reply) => {
    const user = requireUser(req);
    const parsed = EquipBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const equipped = await setEquippedBadge(user.id, parsed.data.tier);
      return reply.send({ equipped });
    } catch (err) {
      if (err instanceof BadgeNotEarnedError) {
        return reply.code(400).send({ error: err.code, tier: err.tier });
      }
      throw err;
    }
  });
}
