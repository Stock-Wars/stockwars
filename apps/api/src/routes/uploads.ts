import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { ImageValidationError, uploadVipImage } from '../lib/storage.js';
import { requireUser } from '../middleware/auth.js';
import { isVip } from '../services/vip.js';

/**
 * Image upload endpoints.
 *
 * Profile-image upload is a VIP perk and is gated server-side: the
 * UI hides/disables the trigger for non-VIPs, and the route 403's
 * `{ error: 'vip_required' }` so a direct API call can't bypass the
 * UI. Stock-image upload remains open to any signed-in stock creator
 * — stock branding (custom tile, color, glyph, verified tick) is the
 * VIP-gated surface, but the underlying tile upload is the only way
 * a creator can ship a stock with art at all.
 *
 *   - POST   /api/uploads/profile-image           — body: { dataUrl }   (VIP only)
 *   - DELETE /api/uploads/profile-image           — clear avatar         (VIP only)
 *   - POST   /api/uploads/stock-image             — body: { stockId, dataUrl }
 *   - DELETE /api/uploads/stock-image/:stockId    — clear stock image
 *   - POST   /api/uploads/pending-stock-image     — body: { dataUrl } (used by the create flow)
 */

const ProfileBody = z.object({
  // ~2 MB cap on the JSON string — storage helper rejects anything
  // over the 1.5 MB raw cap inside that.
  dataUrl: z.string().max(2_500_000),
});

const StockBody = z.object({
  stockId: z.string().min(1).max(64),
  dataUrl: z.string().max(2_500_000),
});

const PendingStockBody = z.object({
  dataUrl: z.string().max(2_500_000),
});

export async function uploadRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/uploads/profile-image', async (req, reply) => {
    const user = requireUser(req);
    if (!(await isVip(user.id))) {
      return reply.code(403).send({ error: 'vip_required' });
    }
    const parsed = ProfileBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const { url } = await uploadVipImage({
        userId: user.id,
        kind: 'profile',
        dataUrl: parsed.data.dataUrl,
      });
      await prisma.user.update({
        where: { id: user.id },
        data: { profileImageUrl: url },
      });
      req.log.info({ userId: user.id }, '[uploads] profile image saved');
      return reply.send({ url });
    } catch (err) {
      return mapUploadError(err, reply);
    }
  });

  /**
   * Clearing the avatar isn't strictly a VIP-only action — a lapsed VIP
   * who wants to remove their old picture should be allowed to. So
   * DELETE is open to any signed-in user; only the POST that adds new
   * pixels checks `isVip`.
   */
  app.delete('/api/uploads/profile-image', async (req, reply) => {
    const user = requireUser(req);
    await prisma.user.update({
      where: { id: user.id },
      data: { profileImageUrl: null },
    });
    return reply.send({ ok: true });
  });

  app.post('/api/uploads/stock-image', async (req, reply) => {
    const user = requireUser(req);
    const parsed = StockBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    const stock = await prisma.stock.findUnique({
      where: { id: parsed.data.stockId },
      select: { id: true, creatorId: true },
    });
    if (!stock) return reply.code(404).send({ error: 'stock_not_found' });
    if (stock.creatorId !== user.id) {
      return reply.code(403).send({ error: 'not_stock_creator' });
    }
    try {
      const { url } = await uploadVipImage({
        userId: user.id,
        kind: 'stock',
        dataUrl: parsed.data.dataUrl,
      });
      await prisma.stock.update({
        where: { id: stock.id },
        data: { customImageUrl: url },
      });
      req.log.info({ userId: user.id, stockId: stock.id }, '[uploads] stock image saved');
      return reply.send({ url });
    } catch (err) {
      return mapUploadError(err, reply);
    }
  });

  /**
   * Pre-create stock image — returns the persisted URL for the
   * launch-a-stock flow, where there's no stockId yet to authorize
   * against. The URL gets threaded through `POST /api/stocks` as
   * `customImageUrl`.
   */
  app.post('/api/uploads/pending-stock-image', async (req, reply) => {
    const user = requireUser(req);
    const parsed = PendingStockBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const { url } = await uploadVipImage({
        userId: user.id,
        kind: 'stock',
        dataUrl: parsed.data.dataUrl,
      });
      req.log.info({ userId: user.id }, '[uploads] pending stock image generated');
      return reply.send({ url });
    } catch (err) {
      return mapUploadError(err, reply);
    }
  });

  app.delete<{ Params: { stockId: string } }>(
    '/api/uploads/stock-image/:stockId',
    async (req, reply) => {
      const user = requireUser(req);
      const { stockId } = req.params;
      const stock = await prisma.stock.findUnique({
        where: { id: stockId },
        select: { id: true, creatorId: true },
      });
      if (!stock) return reply.code(404).send({ error: 'stock_not_found' });
      if (stock.creatorId !== user.id) {
        return reply.code(403).send({ error: 'not_stock_creator' });
      }
      await prisma.stock.update({
        where: { id: stock.id },
        data: { customImageUrl: null },
      });
      return reply.send({ ok: true });
    },
  );

  /**
   * Pending clan-image upload — used by the create-clan flow before any
   * Clan row exists. VIP-gated (matches the rest of the clans feature)
   * and never persisted server-side; the URL is threaded through
   * `POST /api/clans` as `imageUrl`.
   */
  app.post('/api/uploads/pending-clan-image', async (req, reply) => {
    const user = requireUser(req);
    if (!(await isVip(user.id))) {
      return reply.code(403).send({ error: 'vip_required', feature: 'clans' });
    }
    const parsed = PendingStockBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const { url } = await uploadVipImage({
        userId: user.id,
        kind: 'clan',
        dataUrl: parsed.data.dataUrl,
      });
      req.log.info({ userId: user.id }, '[uploads] pending clan image generated');
      return reply.send({ url });
    } catch (err) {
      return mapUploadError(err, reply);
    }
  });
}

function mapUploadError(
  err: unknown,
  reply: { code: (n: number) => { send: (b: unknown) => unknown } },
) {
  if (err instanceof ImageValidationError) {
    return reply.code(400).send({ error: 'image_invalid', reason: err.reason });
  }
  throw err;
}
