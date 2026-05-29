import {
  TOTAL_SUPPLY,
  cashForShares,
  listingProgressPct,
  marketCapCents,
  priceCentiCents,
  priceCents,
} from '@stockwars/config';
import type { Prisma } from '@stockwars/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { StockNotFoundError, TickerTakenError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireAdminRead } from '../middleware/require-admin.js';
import {
  InvalidForceRenameError,
  StockAlreadyForceDeletedError,
  forceDeleteStock,
  forceRenameStock,
} from '../services/admin-stock-actions.js';
import { isStockTrending } from '../services/discovery.js';

const ForceRenameBody = z.object({
  newTicker: z
    .string()
    .min(1)
    .max(10)
    .regex(/^[A-Za-z0-9]+$/, 'Ticker must be alphanumeric'),
  newName: z.string().min(1).max(32),
  reason: z.string().min(1).max(500),
});

const ForceDeleteBody = z.object({
  reason: z.string().min(1).max(500),
  settleHolders: z.boolean().default(true),
  refundCreator: z.boolean().default(false),
});

export async function adminStockRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/admin/stocks/:stockId/force-rename', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { stockId } = req.params as { stockId: string };
    const parsed = ForceRenameBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const stock = await forceRenameStock({
        stockId,
        adminId: admin.id,
        newTicker: parsed.data.newTicker,
        newName: parsed.data.newName,
        reason: parsed.data.reason,
      });
      return {
        stock: {
          id: stock.id,
          ticker: stock.ticker,
          displayName: stock.displayName,
          forceRenamedAt: stock.forceRenamedAt?.toISOString() ?? null,
          originalTicker: stock.originalTicker,
          originalName: stock.originalName,
        },
      };
    } catch (err) {
      if (err instanceof StockNotFoundError) {
        reply.code(404).send({ error: 'stock_not_found' });
        return reply;
      }
      if (err instanceof StockAlreadyForceDeletedError) {
        reply.code(409).send({ error: 'stock_force_deleted' });
        return reply;
      }
      if (err instanceof TickerTakenError) {
        reply.code(409).send({ error: 'ticker_taken', ticker: err.ticker });
        return reply;
      }
      if (err instanceof InvalidForceRenameError) {
        reply.code(400).send({ error: err.code, rule: err.rule, field: err.field });
        return reply;
      }
      throw err;
    }
  });

  app.post('/api/admin/stocks/:stockId/force-delete', async (req, reply) => {
    const admin = await requireAdmin(req, reply);
    if (!admin) return reply;
    const { stockId } = req.params as { stockId: string };
    const parsed = ForceDeleteBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await forceDeleteStock({
        stockId,
        adminId: admin.id,
        reason: parsed.data.reason,
        settleHolders: parsed.data.settleHolders,
        refundCreator: parsed.data.refundCreator,
      });
      return {
        stockId: result.stockId,
        holdersRefunded: result.holdersRefunded,
        totalRefundedCents: result.totalRefundedCents.toString(),
        creatorRefundedCents: result.creatorRefundedCents.toString(),
      };
    } catch (err) {
      if (err instanceof StockNotFoundError) {
        reply.code(404).send({ error: 'stock_not_found' });
        return reply;
      }
      if (err instanceof StockAlreadyForceDeletedError) {
        reply.code(409).send({ error: 'stock_force_deleted' });
        return reply;
      }
      throw err;
    }
  });

  // Phase 6 follow-up: paginated stock directory for /admin/stocks.
  // Force-deleted stocks are HIDDEN by default — they clutter the
  // list and admins almost always want the live roster. Pass
  // `?includeRemoved=true` to surface them when an audit is needed
  // (the modlog + per-user trades still show the historical record
  // either way). Optional `?q=` searches ticker + displayName.
  app.get('/api/admin/stocks', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const query = req.query as Record<string, string | undefined>;
    const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit ?? '50', 10) || 50));
    const cursor = query.cursor ?? null;
    const search = (query.q ?? '').trim();
    const includeRemoved = query.includeRemoved === 'true';
    const where: Prisma.StockWhereInput = {
      ...(includeRemoved ? {} : { forceDeletedAt: null }),
      ...(search
        ? {
            OR: [
              { ticker: { contains: search.toUpperCase(), mode: 'insensitive' as const } },
              { displayName: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(cursor ? { id: { lt: cursor } } : {}),
    };
    const rows = await prisma.stock.findMany({
      where,
      orderBy: { id: 'desc' },
      take: limit + 1,
      select: {
        id: true,
        ticker: true,
        displayName: true,
        cashIn: true,
        sharesOut: true,
        volume24hCents: true,
        holderCount: true,
        likeCount: true,
        viewerCount: true,
        status: true,
        forceDeletedAt: true,
        forceRenamedAt: true,
        originalTicker: true,
        createdAt: true,
        creator: { select: { id: true, username: true } },
      },
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
    return {
      stocks: page.map((s) => ({
        id: s.id,
        ticker: s.ticker,
        displayName: s.displayName,
        priceCents: priceCents(s.cashIn, s.sharesOut).toString(),
        marketCapCents: marketCapCents(s.cashIn, s.sharesOut).toString(),
        volume24hCents: s.volume24hCents.toString(),
        holderCount: s.holderCount,
        likeCount: s.likeCount,
        viewerCount: s.viewerCount,
        status: s.status,
        forceDeletedAt: s.forceDeletedAt?.toISOString() ?? null,
        forceRenamedAt: s.forceRenamedAt?.toISOString() ?? null,
        originalTicker: s.originalTicker,
        createdAt: s.createdAt.toISOString(),
        creator: { id: s.creator.id, username: s.creator.username },
      })),
      nextCursor,
    };
  });

  // Phase 6 follow-up: rich stock detail for /admin/stocks/:stockId.
  // Composes the data the spec asks for (creator, holders, recent
  // trades, ATH, 24h vol, comments, views, likes, listing %,
  // trending, buy/sell ratio for that stock). Caps each list to 100.
  app.get('/api/admin/stocks/:stockId/detail', async (req, reply) => {
    const admin = await requireAdminRead(req, reply);
    if (!admin) return reply;
    const { stockId } = req.params as { stockId: string };
    const stock = await prisma.stock.findUnique({
      where: { id: stockId },
      include: { creator: { select: { id: true, username: true } } },
    });
    if (!stock) {
      reply.code(404).send({ error: 'stock_not_found' });
      return reply;
    }

    const [topHoldings, recentTrades, buyTrades, sellTrades, comments, isTrending, reportsAgainst] =
      await Promise.all([
        // Top 50 holders by share count, with mark-to-market value via
        // cashForShares against the current curve (matches portfolio
        // surface so the admin sees the same numbers users do).
        prisma.holding.findMany({
          where: { stockId: stock.id, shares: { gt: 0n } },
          orderBy: { shares: 'desc' },
          take: 50,
          include: { user: { select: { id: true, username: true, isDeleted: true } } },
        }),
        // Recent BUY/SELL trades only — admin force-liquidations show in
        // the modlog, not the per-stock activity feed.
        prisma.trade.findMany({
          where: { stockId: stock.id, type: { in: ['BUY', 'SELL'] } },
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: { user: { select: { id: true, username: true } } },
        }),
        prisma.trade.count({ where: { stockId: stock.id, type: 'BUY' } }),
        prisma.trade.count({ where: { stockId: stock.id, type: 'SELL' } }),
        prisma.comment.findMany({
          where: { stockId: stock.id },
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: { user: { select: { id: true, username: true } } },
        }),
        isStockTrending(stock.id),
        prisma.moderationReport.findMany({
          where: { targetType: 'STOCK', targetId: stock.id },
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            reason: true,
            status: true,
            detail: true,
            createdAt: true,
            reporter: { select: { id: true, username: true } },
          },
        }),
      ]);

    const totalTrades = buyTrades + sellTrades;
    const buyRatio = totalTrades === 0 ? 0 : buyTrades / totalTrades;

    return {
      stock: {
        id: stock.id,
        ticker: stock.ticker,
        displayName: stock.displayName,
        description: stock.description,
        creator: { id: stock.creator.id, username: stock.creator.username },
        cashIn: stock.cashIn.toString(),
        sharesOut: stock.sharesOut.toString(),
        priceCents: priceCents(stock.cashIn, stock.sharesOut).toString(),
        priceCentiCents: priceCentiCents(stock.cashIn, stock.sharesOut).toString(),
        marketCapCents: marketCapCents(stock.cashIn, stock.sharesOut).toString(),
        // ATH price derives from the cashIn high-water mark.
        athPriceCentiCents: priceCentiCents(stock.maxCashInCents, 0n).toString(),
        maxCashInCents: stock.maxCashInCents.toString(),
        volume24hCents: stock.volume24hCents.toString(),
        holderCount: stock.holderCount,
        likeCount: stock.likeCount,
        viewerCount: stock.viewerCount,
        status: stock.status,
        listingProgressPct: listingProgressPct(stock.cashIn),
        isTrending,
        forceDeletedAt: stock.forceDeletedAt?.toISOString() ?? null,
        forceRenamedAt: stock.forceRenamedAt?.toISOString() ?? null,
        originalTicker: stock.originalTicker,
        originalName: stock.originalName,
        createdAt: stock.createdAt.toISOString(),
        lastTradedAt: stock.lastTradedAt.toISOString(),
        listedAt: stock.listedAt?.toISOString() ?? null,
      },
      topHolders: topHoldings.map((h) => {
        // Mark-to-market via the curve at the LIVE stock state. We
        // have it as closed-over `stock`. Defensive against the rare
        // sum(holdings) > sharesOut drift case where cashForShares
        // would clamp.
        const mtm =
          h.shares > 0n && stock.sharesOut >= h.shares
            ? cashForShares(stock.cashIn, stock.sharesOut, h.shares)
            : 0n;
        return {
          userId: h.userId,
          username: h.user.isDeleted ? 'deleted' : h.user.username,
          shares: h.shares.toString(),
          pctOfSupply: Number((h.shares * 10_000n) / TOTAL_SUPPLY) / 100,
          marketValueCents: mtm.toString(),
        };
      }),
      recentTrades: recentTrades.map((t) => ({
        id: t.id,
        type: t.type,
        shares: t.shares.toString(),
        totalCents: t.totalCents.toString(),
        feeCents: t.feeCents.toString(),
        createdAt: t.createdAt.toISOString(),
        user: { id: t.user.id, username: t.user.username },
      })),
      buyCount: buyTrades,
      sellCount: sellTrades,
      buyRatio,
      comments: comments.map((c) => ({
        id: c.id,
        body: c.body,
        parentId: c.parentId,
        deletedAt: c.deletedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
        user: { id: c.user.id, username: c.user.username },
      })),
      reportsAgainst: reportsAgainst.map((r) => ({
        id: r.id,
        reason: r.reason,
        status: r.status,
        detail: r.detail,
        createdAt: r.createdAt.toISOString(),
        reporter: r.reporter ? { id: r.reporter.id, username: r.reporter.username } : null,
      })),
    };
  });
}
