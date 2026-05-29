import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { InvalidVipBrandingError, VipRequiredError } from '../lib/errors.js';
import { requireUser } from '../middleware/auth.js';
import { updateMyCosmetics } from '../services/cosmetics.js';

const Body = z
  .object({
    vipUsernameColor: z.string().max(16).nullable().optional(),
    vipUsernameGlow: z.boolean().optional(),
    // Up to 3 display badges shown on the profile. Service-layer
    // filters down to owned-only.
    displayBadgeIds: z.array(z.string().max(32)).max(3).optional(),
  })
  .strict();

export async function cosmeticsRoutes(app: FastifyInstance): Promise<void> {
  app.patch('/api/me/cosmetics', async (req, reply) => {
    const user = requireUser(req);
    const parsed = Body.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      await updateMyCosmetics({
        userId: user.id,
        vipUsernameColor: parsed.data.vipUsernameColor,
        vipUsernameGlow: parsed.data.vipUsernameGlow,
        displayBadgeIds: parsed.data.displayBadgeIds,
      });
      return reply.send({ ok: true });
    } catch (err) {
      if (err instanceof VipRequiredError) {
        return reply.code(403).send({ error: 'vip_required', feature: err.feature });
      }
      if (err instanceof InvalidVipBrandingError) {
        return reply.code(400).send({ error: 'invalid_vip_branding', field: err.field });
      }
      throw err;
    }
  });
}
