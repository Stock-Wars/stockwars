import {
  VIP_INTRO_PRICE_USD_MONTHLY,
  VIP_PRICE_USD_ANNUAL,
  VIP_PRICE_USD_MONTHLY,
} from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireUser } from '../middleware/auth.js';

const QuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
});

/**
 * Paginated purchase history. Cursor-based — `cursor` is the id of the
 * last row from the previous page, the next call returns rows whose
 * createdAt is strictly older.
 */
export async function purchaseRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/purchases/me', async (req, reply) => {
    const user = requireUser(req);
    const parsed = QuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_query', issues: parsed.error.issues });
    }
    const { limit, cursor } = parsed.data;

    const cursorRow = cursor
      ? await prisma.purchase.findUnique({
          where: { id: cursor },
          select: { id: true, createdAt: true, userId: true },
        })
      : null;
    if (cursor && (!cursorRow || cursorRow.userId !== user.id)) {
      return reply.code(400).send({ error: 'invalid_cursor' });
    }

    const rows = await prisma.purchase.findMany({
      where: {
        userId: user.id,
        ...(cursorRow ? { createdAt: { lt: cursorRow.createdAt } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        amountCents: true,
        currency: true,
        status: true,
        packTier: true,
        cashGrantedCents: true,
        cosmeticGranted: true,
        refundedAt: true,
        refundedAmountCents: true,
        createdAt: true,
      },
    });

    const hasMore = rows.length > limit;
    const items = (hasMore ? rows.slice(0, -1) : rows).map((p) => ({
      id: p.id,
      amountCents: p.amountCents,
      currency: p.currency,
      status: p.status,
      packTier: p.packTier,
      // BigInt → string for JSON safety.
      cashGrantedCents: p.cashGrantedCents?.toString() ?? null,
      cosmeticGranted: p.cosmeticGranted,
      refundedAt: p.refundedAt?.toISOString() ?? null,
      refundedAmountCents: p.refundedAmountCents,
      createdAt: p.createdAt.toISOString(),
    }));

    // VIP subscriptions live in their own table — no per-period
    // Purchase row is written. Surface the user's subscription as
    // a synthetic entry on the first page so the receipts list
    // reflects "I'm paying for VIP" alongside one-time pack
    // purchases. Skipped on subsequent pages (cursor present) so
    // the synthetic row only appears once.
    if (!cursor) {
      const sub = await prisma.subscription.findUnique({
        where: { userId: user.id },
        select: {
          id: true,
          status: true,
          plan: true,
          createdAt: true,
          canceledAt: true,
          currentPeriodStart: true,
        },
      });
      if (sub) {
        const amountUsd =
          sub.plan === 'VIP_YEARLY'
            ? VIP_PRICE_USD_ANNUAL
            : ageMonths(sub.createdAt) < 2
              ? VIP_INTRO_PRICE_USD_MONTHLY
              : VIP_PRICE_USD_MONTHLY;
        items.unshift({
          id: `sub_${sub.id}`,
          amountCents: Math.round(amountUsd * 100),
          currency: 'usd',
          status: sub.status === 'ACTIVE' ? 'COMPLETED' : 'PENDING',
          packTier: null,
          cashGrantedCents: null,
          cosmeticGranted: sub.plan === 'VIP_YEARLY' ? 'vip_yearly' : 'vip_monthly',
          refundedAt: sub.canceledAt?.toISOString() ?? null,
          refundedAmountCents: null,
          createdAt: sub.currentPeriodStart.toISOString(),
        });
        items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      }
    }

    return reply.send({
      items,
      nextCursor: hasMore ? items[items.length - 1]?.id : null,
    });
  });
}

function ageMonths(createdAt: Date): number {
  const ms = Date.now() - createdAt.getTime();
  return ms / (1000 * 60 * 60 * 24 * 30);
}
