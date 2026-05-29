import {
  TOTAL_SUPPLY,
  cashForShares,
  marketCapCents,
  priceCentiCents,
  priceCents,
} from '@stockwars/config';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { weekStart } from '../lib/time-buckets.js';
import { USER_COSMETICS_SELECT, toUserCosmetics } from '../lib/user-cosmetics.js';
import { areMutuallyHidden, hiddenUserIds } from '../services/blocks.js';
import { discoveryFeed } from '../services/discovery.js';
import { topCreators, topStocks, topTraders } from '../services/leaderboards.js';
import { getMonthlyStockUsage } from '../services/stocks.js';
import { isVip } from '../services/vip.js';
import { type ChartRange, loadPriceHistoryCandles } from './stocks.js';

/**
 * Public, unauthenticated endpoints. The auth middleware bypasses every
 * route under `/api/public/`. These power:
 *   - SSR `generateMetadata` on /s/[ticker] and /u/[username]
 *   - Edge-runtime OG image route handlers (apps/web/src/app/api/og/*)
 *   - Link previews / Discord unfurls / iMessage rich previews
 *
 * Anything you add here is visible to the world — no balances, email,
 * recent activity, or anything that could de-anonymize a guest. The
 * profile data we expose mirrors what's already implicitly public via
 * leaderboards.
 */
export async function publicRoutes(app: FastifyInstance): Promise<void> {
  // Public "top stocks right now" rail — drives the landing page's
  // featured-stocks grid. Uses the same trending ranking as the
  // signed-in /api/discovery/feed `trending` filter, but with
  // `viewerUserId: null` so per-row like state stays neutral and
  // anonymous browsers can hit it without an auth header.
  app.get<{ Querystring: { limit?: string } }>(
    '/api/public/stocks/featured',
    async (req, reply) => {
      const FeaturedQuery = z.object({
        limit: z.coerce.number().int().min(1).max(20).default(10),
      });
      const parsed = FeaturedQuery.safeParse(req.query);
      if (!parsed.success) {
        reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
        return reply;
      }
      const feed = await discoveryFeed({
        filter: 'trending',
        limit: parsed.data.limit,
        cursor: null,
        q: null,
        viewerUserId: null,
      });
      return { items: feed.items };
    },
  );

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
        isDeleted: true,
        cashBalance: true,
        ...USER_COSMETICS_SELECT,
      },
    });
    if (!user || user.isBanned || user.isDeleted) {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }
    // Block enforcement — return 404 (not 403) so the blocked party
    // can't even confirm the profile exists. Either-direction block
    // hides both sides. The auth middleware sets `req.user` when a
    // valid session is attached; anonymous viewers fall through.
    const viewerId = req.user?.id ?? null;
    if (viewerId && viewerId !== user.id) {
      const hidden = await areMutuallyHidden(viewerId, user.id);
      if (hidden) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
    }

    const since = weekStart();
    const [stocksCreated, tradesMade, holdings, weeklyPnl, viewedIsVip] = await Promise.all([
      prisma.stock.count({ where: { creatorId: user.id, status: { not: 'REMOVED' } } }),
      prisma.trade.count({ where: { userId: user.id } }),
      prisma.holding.findMany({
        where: { userId: user.id, shares: { gt: 0n } },
        select: { shares: true, stock: { select: { cashIn: true, sharesOut: true } } },
      }),
      prisma.realizedPnl.aggregate({
        where: { userId: user.id, weekStart: { gte: since } },
        _sum: { amountCents: true },
      }),
      isVip(user.id),
    ]);
    const monthlyStocks = await getMonthlyStockUsage(user.id, viewedIsVip);

    // Holdings value: curve sell-out (`cashForShares`) per holding,
    // matching the portfolio surface in /api/me/portfolio and the
    // leaderboard's net-worth math. Naive `priceCents * shares`
    // overstates wealth on big positions because the AMM curve has
    // slippage — a holder of 289k shares of a $0.47-priced stock
    // can't actually realize 289k × $0.47, the curve discounts it
    // down. Using `cashForShares` keeps every surface consistent.
    let holdingsValueCents = 0n;
    for (const h of holdings) {
      if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
        holdingsValueCents += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
      }
    }
    const netWorthCents = user.cashBalance + holdingsValueCents;

    return {
      // Phase 6: surface the User.id so the profile page's Report button
      // can target it. Already public via the leaderboards endpoints,
      // and the username → id mapping isn't a security secret (it's a
      // fixed cuid mapped to a public username). Required because
      // `POST /api/reports` keys on User.id, not username.
      id: user.id,
      username: user.username,
      claimed: user.accountClaimedAt !== null,
      joinedAt: user.createdAt.toISOString(),
      stats: {
        stocksCreated,
        tradesMade,
        // Net worth and weekly P&L are already implicitly public via the
        // leaderboard endpoints — surfacing them here just makes the OG
        // image possible without burning a leaderboard query.
        netWorthCents: netWorthCents.toString(),
        weeklyRealizedPnlCents: (weeklyPnl._sum.amountCents ?? 0n).toString(),
      },
      monthlyStocks,
      ...toUserCosmetics(user),
    };
  });

  /**
   * Public roster of stocks a user has created. Powers the "Stocks
   * by @user" panel on the profile page. Sorted by recent activity
   * (lastTradedAt desc) so the most-relevant stocks lead. Active
   * stocks only — REMOVED ones don't surface on a public profile.
   */
  app.get<{ Params: { username: string } }>(
    '/api/public/users/:username/stocks',
    async (req, reply) => {
      const { username } = req.params;
      const user = await prisma.user.findUnique({
        where: { username },
        select: { id: true, isBanned: true, isDeleted: true },
      });
      if (!user || user.isBanned || user.isDeleted) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      const stocks = await prisma.stock.findMany({
        where: {
          creatorId: user.id,
          status: { in: ['ACTIVE', 'LISTED'] },
          // Public profile lists global stocks only — clan-scoped
          // stocks stay invisible to non-members.
          clanId: null,
        },
        orderBy: { lastTradedAt: 'desc' },
        take: 24,
        select: {
          ticker: true,
          displayName: true,
          cashIn: true,
          sharesOut: true,
          holderCount: true,
          listedAt: true,
          customImageUrl: true,
          customColorPrimary: true,
          customColorAccent: true,
        },
      });
      return {
        stocks: stocks.map((s) => ({
          ticker: s.ticker,
          displayName: s.displayName,
          priceCentiCents: priceCentiCents(s.cashIn, s.sharesOut).toString(),
          marketCapCents: marketCapCents(s.cashIn, s.sharesOut).toString(),
          holderCount: s.holderCount,
          listed: s.listedAt !== null,
          customImageUrl: s.customImageUrl,
          customColorPrimary: s.customColorPrimary,
          customColorAccent: s.customColorAccent,
        })),
      };
    },
  );

  /**
   * Recent public trades for a user. The profile page uses these
   * to render an activity feed — useful social signal without
   * leaking anything that isn't already visible per-stock (every
   * trade is rendered on the stock detail page anyway with the
   * trader's username). Capped at 12 most-recent.
   */
  app.get<{ Params: { username: string } }>(
    '/api/public/users/:username/trades',
    async (req, reply) => {
      const { username } = req.params;
      const user = await prisma.user.findUnique({
        where: { username },
        select: { id: true, isBanned: true, isDeleted: true },
      });
      if (!user || user.isBanned || user.isDeleted) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      const trades = await prisma.trade.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: {
          id: true,
          type: true,
          shares: true,
          totalCents: true,
          createdAt: true,
          stock: {
            select: {
              ticker: true,
              displayName: true,
              customImageUrl: true,
              customColorPrimary: true,
              customColorAccent: true,
            },
          },
        },
      });
      return {
        trades: trades.map((t) => ({
          id: t.id,
          type: t.type,
          ticker: t.stock.ticker,
          stockDisplayName: t.stock.displayName,
          shares: t.shares.toString(),
          totalCents: t.totalCents.toString(),
          createdAt: t.createdAt.toISOString(),
          customImageUrl: t.stock.customImageUrl,
          customColorPrimary: t.stock.customColorPrimary,
          customColorAccent: t.stock.customColorAccent,
        })),
      };
    },
  );

  app.get<{ Params: { ticker: string } }>('/api/public/stocks/:ticker', async (req, reply) => {
    const ticker = req.params.ticker.toUpperCase();
    const stock = await prisma.stock.findUnique({
      where: { ticker },
      select: {
        id: true,
        ticker: true,
        displayName: true,
        description: true,
        status: true,
        cashIn: true,
        sharesOut: true,
        holderCount: true,
        createdAt: true,
        listedAt: true,
        creatorId: true,
        creator: { select: { username: true, isDeleted: true } },
      },
    });
    if (!stock || stock.status === 'REMOVED') {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }
    // Block enforcement — a viewer who has blocked the creator (or
    // is blocked by them) gets a 404 on the stock detail. Comments
    // are filtered separately so even if a stock somehow leaks
    // through the listing, the comment thread is still scrubbed.
    const viewerId = req.user?.id ?? null;
    if (viewerId && viewerId !== stock.creatorId) {
      const hidden = await areMutuallyHidden(viewerId, stock.creatorId);
      if (hidden) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
    }

    // 24h price change — read the oldest PriceHistory row inside the
    // last 24h and compare to the current curve-derived price. Falls
    // back to "since launch" for stocks under 24h old, matching the
    // logic on the authenticated stock-detail endpoint.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [oldestSince, tradeCount24h] = await Promise.all([
      prisma.priceHistory.findFirst({
        where: { stockId: stock.id, timestamp: { gte: yesterday } },
        orderBy: { timestamp: 'asc' },
        select: { priceCents: true },
      }),
      prisma.trade.count({
        where: { stockId: stock.id, createdAt: { gte: yesterday } },
      }),
    ]);

    const currentPriceCents = priceCents(stock.cashIn, stock.sharesOut);
    let change24hBps: number | null = null;
    if (oldestSince && oldestSince.priceCents > 0n) {
      const numerator = (currentPriceCents - oldestSince.priceCents) * 10_000n;
      change24hBps = Number(numerator / oldestSince.priceCents);
    }

    return {
      ticker: stock.ticker,
      displayName: stock.displayName,
      description: stock.description,
      creatorUsername: stock.creator.isDeleted ? null : stock.creator.username,
      priceCentiCents: priceCentiCents(stock.cashIn, stock.sharesOut).toString(),
      priceCents: currentPriceCents.toString(),
      marketCapCents: marketCapCents(stock.cashIn, stock.sharesOut).toString(),
      holderCount: stock.holderCount,
      change24hBps,
      tradeCount24h,
      status: stock.status,
      createdAt: stock.createdAt.toISOString(),
      listedAt: stock.listedAt ? stock.listedAt.toISOString() : null,
    };
  });

  // OHLC candles for the stock OG image. Returns the same candle
  // shape the authed price-history endpoint uses, so the OG renderer
  // shares the candlestick logic with the in-app chart. We accept
  // a range but trim to the most recent N candles so the image
  // never has to fit 1000+ ticks. Public/unauthed because it's the
  // data behind a publicly-shared link preview.
  const PublicCandlesQuery = z.object({
    range: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', 'all']).default('1h'),
    limit: z.coerce.number().int().min(1).max(120).default(48),
  });
  app.get<{ Params: { ticker: string } }>(
    '/api/public/stocks/:ticker/candles',
    async (req, reply) => {
      const ticker = req.params.ticker.toUpperCase();
      const parsed = PublicCandlesQuery.safeParse(req.query);
      if (!parsed.success) {
        reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
        return reply;
      }
      const stock = await prisma.stock.findUnique({
        where: { ticker },
        select: { id: true, status: true },
      });
      if (!stock || stock.status === 'REMOVED') {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      const result = await loadPriceHistoryCandles(stock.id, parsed.data.range as ChartRange);
      // Take the most recent `limit` candles. Slicing the tail rather
      // than the head means a long-lived stock's recent price action
      // is what shows up in the share preview, which is what users
      // actually want.
      const candles = result.candles.slice(-parsed.data.limit);
      return { candles, bucketSeconds: result.bucketSeconds };
    },
  );

  // Sparkline data for the stock OG image. Fetches the last 24h of
  // price-history rows, downsamples to ~60 points, returns plain
  // numbers (cents) so the edge handler can hand-roll the SVG path
  // without pulling Recharts into the bundle.
  app.get<{ Params: { ticker: string } }>(
    '/api/public/stocks/:ticker/sparkline',
    async (req, reply) => {
      const ticker = req.params.ticker.toUpperCase();
      const stock = await prisma.stock.findUnique({
        where: { ticker },
        select: { id: true, status: true },
      });
      if (!stock || stock.status === 'REMOVED') {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const rows = await prisma.priceHistory.findMany({
        where: { stockId: stock.id, timestamp: { gte: yesterday } },
        orderBy: { timestamp: 'asc' },
        select: { priceCents: true, timestamp: true },
        take: 1000,
      });
      // Downsample: take every Nth point so we end up with ~60 samples.
      const target = 60;
      const step = Math.max(1, Math.floor(rows.length / target));
      const sampled: Array<{ t: number; p: number }> = [];
      for (let i = 0; i < rows.length; i += step) {
        const r = rows[i];
        if (!r) continue;
        sampled.push({ t: r.timestamp.getTime(), p: Number(r.priceCents) });
      }
      // Always include the most recent point so the sparkline tip
      // matches the headline price.
      const last = rows[rows.length - 1];
      if (
        last &&
        (sampled.length === 0 || sampled[sampled.length - 1]?.t !== last.timestamp.getTime())
      ) {
        sampled.push({ t: last.timestamp.getTime(), p: Number(last.priceCents) });
      }
      return { points: sampled };
    },
  );

  // Single trade lookup, just enough to render the trade-win OG card.
  // We embed the realized-P&L cents (signed) so the renderer doesn't
  // need to recompute cost basis. The trade row is treated as quasi-
  // public because the share URL itself is the link — anyone with the
  // tradeId already had it shared with them.
  const TradeIdParam = z.object({ tradeId: z.string().min(1).max(128) });
  app.get('/api/public/trades/:tradeId', async (req, reply) => {
    const parsed = TradeIdParam.safeParse(req.params);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_params' });
      return reply;
    }
    const trade = await prisma.trade.findUnique({
      where: { id: parsed.data.tradeId },
      select: {
        id: true,
        type: true,
        shares: true,
        totalCents: true,
        feeCents: true,
        createdAt: true,
        user: { select: { username: true, isBanned: true, isDeleted: true } },
        stock: { select: { ticker: true, displayName: true, status: true } },
      },
    });
    if (!trade || trade.user.isBanned || trade.user.isDeleted || trade.stock.status === 'REMOVED') {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }

    // Realized P&L for SELLs: read from the RealizedPnl table by the
    // (userId, stockId, createdAt) the trade row carries. Multiple
    // sells on the same stock can collide in the same week so we
    // narrow by createdAt window. BUYs don't have realized P&L —
    // return null and let the renderer choose a different layout.
    let realizedPnlCents: string | null = null;
    if (trade.type === 'SELL') {
      // Match by createdAt to the second — RealizedPnl rows are
      // created in the same transaction as the Trade so timestamps
      // line up within microseconds. A 5-second window covers
      // any clock drift from system load without false matches.
      const window = 5_000;
      const after = new Date(trade.createdAt.getTime() - window);
      const before = new Date(trade.createdAt.getTime() + window);
      const pnlExact = await prisma.realizedPnl.findFirst({
        where: {
          createdAt: { gte: after, lte: before },
          stock: { ticker: trade.stock.ticker },
          user: { username: trade.user.username },
        },
        orderBy: { createdAt: 'desc' },
        select: { amountCents: true },
      });
      if (pnlExact) realizedPnlCents = pnlExact.amountCents.toString();
    }

    return {
      tradeId: trade.id,
      type: trade.type,
      ticker: trade.stock.ticker,
      stockDisplayName: trade.stock.displayName,
      username: trade.user.username,
      shares: trade.shares.toString(),
      totalCents: trade.totalCents.toString(),
      feeCents: trade.feeCents.toString(),
      realizedPnlCents,
      createdAt: trade.createdAt.toISOString(),
    };
  });

  // Public leaderboard rank lookup for the leaderboard-rank OG image.
  // Returns the user's current rank in the named category if they're
  // in the top 100, plus enough data to render the card.
  app.get<{ Params: { userId: string }; Querystring: { category?: string } }>(
    '/api/public/users/by-id/:userId/leaderboard-rank',
    async (req, reply) => {
      const { userId } = req.params;
      const category = (req.query.category ?? 'top_traders_weekly').toLowerCase();
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          username: true,
          isBanned: true,
          isDeleted: true,
          cashBalance: true,
        },
      });
      if (!user || user.isBanned || user.isDeleted) {
        reply.code(404).send({ error: 'not_found' });
        return reply;
      }

      // Compute the user's rank inline. For the OG image we only need
      // top-100 placement — re-running the full leaderboard query
      // here is fine (cached at the CDN edge for 5 minutes alongside
      // the image response).
      if (category === 'top_traders_weekly') {
        const since = weekStart();
        const rows = await prisma.realizedPnl.groupBy({
          by: ['userId'],
          where: { weekStart: { gte: since } },
          _sum: { amountCents: true },
          orderBy: { _sum: { amountCents: 'desc' } },
          take: 100,
        });
        const idx = rows.findIndex((r) => r.userId === user.id);
        if (idx === -1) {
          reply.code(404).send({ error: 'not_ranked' });
          return reply;
        }
        return {
          username: user.username,
          rank: idx + 1,
          category: 'TOP_TRADERS_WEEKLY' as const,
          metricCents: (rows[idx]?._sum.amountCents ?? 0n).toString(),
          metricLabel: 'realized this week',
        };
      }

      reply.code(400).send({ error: 'unsupported_category' });
      return reply;
    },
  );

  /**
   * Public clan profile. Mirrors the user public-profile shape — name,
   * slug, description, image, member count, visibility, createdAt,
   * stocksCount. Used for SSR metadata + OG / Twitter image generation
   * on /clans/[slug] so shared links unfurl with a proper card preview.
   *
   * Returns 404 for disbanded clans (their share links should die
   * along with the clan).
   */
  app.get<{ Params: { slug: string } }>('/api/public/clans/:slug', async (req, reply) => {
    const { slug } = req.params;
    const clan = await prisma.clan.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        imageUrl: true,
        memberCount: true,
        visibility: true,
        createdAt: true,
        disbandedAt: true,
        _count: { select: { stocks: true } },
      },
    });
    if (!clan || clan.disbandedAt) {
      reply.code(404).send({ error: 'not_found' });
      return reply;
    }
    return {
      slug: clan.slug,
      name: clan.name,
      description: clan.description,
      imageUrl: clan.imageUrl,
      memberCount: clan.memberCount,
      visibility: clan.visibility,
      stocksCount: clan._count.stocks,
      createdAt: clan.createdAt.toISOString(),
    };
  });

  /**
   * Public top-3 leaderboards summary — used by the colocated
   * `opengraph-image.tsx` so the social card can flex real winners
   * instead of a static placeholder. Returns a slim shape (rank +
   * username/ticker + headline metric) for each of the three
   * categories the in-app /leaderboards page surfaces, so the OG
   * payload stays light enough to render inside satori's CPU budget.
   *
   * Defaults to `weekly` because the OG card frames itself as a
   * weekly "top of the week" share. `all_time` is callable too in
   * case we ever want to surface an all-time variant.
   */
  app.get<{ Querystring: { period?: 'weekly' | 'all_time' } }>(
    '/api/public/leaderboards/summary',
    async (req) => {
      const period = req.query.period === 'all_time' ? 'all_time' : 'weekly';
      const [traders, creators, stocks] = await Promise.all([
        topTraders({ period, limit: 3, offset: 0 }),
        topCreators({ period, limit: 3, offset: 0 }),
        topStocks({ period, limit: 3, offset: 0, direction: 'gainers' }),
      ]);
      return {
        period,
        traders: traders.map((r) => ({
          rank: r.rank,
          username: r.username,
          netWorthCents: r.netWorthCents,
          weekGainCents: r.weekGainCents,
        })),
        creators: creators.map((r) => ({
          rank: r.rank,
          username: r.username,
          cashInCents: r.cashInCents,
          stocksCount: r.stocksCount,
          topTicker: r.topStock?.ticker ?? null,
        })),
        stocks: stocks.map((r) => ({
          rank: r.rank,
          ticker: r.ticker,
          displayName: r.displayName,
          gainBps: r.gainBps,
        })),
      };
    },
  );
}
