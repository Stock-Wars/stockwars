import {
  CREATOR_INITIAL_BUYIN_CENTS,
  STOCK_CREATION_COST_CENTS,
  TOTAL_SUPPLY,
  marketCapCents,
  priceCentiCents,
  priceCents,
  sharesForCash,
} from '@stockwars/config';
import type { Stock } from '@stockwars/db';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ClanDisbandedError,
  ClanNotFoundError,
  CooldownActiveError,
  InsufficientBalanceError,
  InsufficientHoldingError,
  InsufficientSellableValueError,
  MinTradeError,
  MonthlyLimitReachedError,
  NotClanMemberError,
  ProfanityRejectedError,
  StockNameTakenError,
  StockNotFoundError,
  StockNotTradableError,
  TickerTakenError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { toHoldingDTO, toStockDTO, toTradeDTO } from '../lib/serialize.js';
import {
  TOMBSTONE_COSMETICS,
  USER_COSMETICS_SELECT,
  toUserCosmetics,
} from '../lib/user-cosmetics.js';
import { requireUser } from '../middleware/auth.js';
import { requireNotBanned } from '../middleware/require-not-banned.js';
import { isStockTrending } from '../services/discovery.js';
import { recordStockView, toggleStockLike } from '../services/stock-engagement.js';
import {
  InvalidVipBrandingError,
  StockNameRejectedError,
  VipRequiredError,
  createStock,
  updateStockBranding,
} from '../services/stocks.js';
import { executeBuy, executeSell } from '../services/trades.js';

const CreateStockBody = z.object({
  ticker: z
    .string()
    .min(3)
    .max(10)
    .regex(/^[A-Za-z0-9]+$/, 'Ticker must be alphanumeric (A-Z, 0-9 only)'),
  displayName: z.string().min(1).max(50),
  description: z.string().max(280).optional(),
  // Phase 7 VIP-only branding. Service-layer rejects with 403 if the
  // creator isn't VIP — we accept the keys at parse time so the
  // payload shape is uniform across tiers.
  customColorPrimary: z.string().max(16).optional(),
  customColorAccent: z.string().max(16).optional(),
  customGlyphId: z.string().max(32).optional(),
  customDescription: z.string().max(200).optional(),
  // VIP-uploaded stock tile URL. Comes back from the pending-upload
  // route as a `data:image/...;base64,...` URL whose length is
  // dominated by the encoded image bytes — a 1.5 MB raw image (the
  // storage layer's hard cap) is ~2.1 MB encoded. The ceiling here is
  // a sanity bound that catches grossly malformed input without
  // rejecting a normal photo upload; size + MIME are validated by
  // the storage helper itself, which is the source of truth.
  customImageUrl: z.string().max(2_500_000).optional(),
  // VIP Clans: scope the new stock to a clan. Service verifies the
  // caller is a current member of the named clan before persisting.
  clanId: z.string().min(1).max(64).optional(),
  // VIP verified checkmark — defaults true at the service layer
  // when the creator is VIP. Surfaced here so the create form can
  // let VIPs launch with the lime tick OFF for a subtler look.
  // Non-VIP requests carrying this key are silently ignored
  // (service auto-clears it).
  isVerified: z.boolean().optional(),
});

const UpdateBrandingBody = z.object({
  customColorPrimary: z.string().max(16).nullable().optional(),
  customColorAccent: z.string().max(16).nullable().optional(),
  customGlyphId: z.string().max(32).nullable().optional(),
  customDescription: z.string().max(200).nullable().optional(),
  // VIP-only: toggleable lime checkmark next to the ticker. Defaults
  // to true for stocks created while VIP — but creators can flip it
  // off (subtler look) or back on from the branding page.
  isVerified: z.boolean().optional(),
});

const TradeBody = z.object({
  mode: z.enum(['cash', 'shares']),
  amount: z
    .union([z.string().regex(/^\d+$/), z.number().int().nonnegative()])
    .transform((v) => BigInt(v)),
  // Optional client-supplied UUID. Same key on a retried request returns
  // the original Trade row instead of inserting a second one — defends
  // against React Strict-Mode double-fires and rage-clicks.
  idempotencyKey: z.string().min(1).max(128).optional(),
});

const ListQuery = z.object({
  sort: z.enum(['newest', 'market_cap', 'volume_24h']).default('newest'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

export async function stockRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/stocks', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const parsed = CreateStockBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await createStock({
        userId: user.id,
        ticker: parsed.data.ticker,
        displayName: parsed.data.displayName,
        description: parsed.data.description ?? null,
        customColorPrimary: parsed.data.customColorPrimary ?? null,
        customColorAccent: parsed.data.customColorAccent ?? null,
        customGlyphId: parsed.data.customGlyphId ?? null,
        customDescription: parsed.data.customDescription ?? null,
        customImageUrl: parsed.data.customImageUrl ?? null,
        clanId: parsed.data.clanId ?? null,
        isVerified: parsed.data.isVerified,
      });
      return {
        stock: toStockDTO(result.stock),
        holding: toHoldingDTO(result.holding),
        balanceCents: result.newBalanceCents.toString(),
        autoFlaggedReport: result.autoFlaggedReport,
      };
    } catch (err) {
      if (err instanceof StockNameRejectedError) {
        reply.code(400).send({
          error: err.code,
          rule: err.rule,
          field: err.field,
          ...(err.detail !== undefined ? { detail: err.detail } : {}),
        });
        return reply;
      }
      if (err instanceof InsufficientBalanceError) {
        const needed = STOCK_CREATION_COST_CENTS + CREATOR_INITIAL_BUYIN_CENTS;
        reply.code(402).send({
          error: 'insufficient_balance',
          haveCents: err.currentCents.toString(),
          needCents: needed.toString(),
          message: 'You need $1,500 to create a stock ($1,000 fee + $500 initial buy-in).',
        });
        return reply;
      }
      if (err instanceof CooldownActiveError) {
        reply
          .code(429)
          .header('retry-after', Math.ceil(err.retryAfterMs / 1000))
          .send({
            error: 'cooldown_active',
            retryAfterMs: err.retryAfterMs,
            message: 'You can only create one stock every 10 minutes.',
          });
        return reply;
      }
      if (err instanceof MonthlyLimitReachedError) {
        reply.code(429).send({
          error: 'monthly_limit_reached',
          count: err.count,
          limit: err.limit,
          message: `You've created ${err.count}/${err.limit} stocks this month. Upgrade to VIP for 30/month.`,
        });
        return reply;
      }
      if (err instanceof TickerTakenError) {
        reply
          .code(409)
          .send({ error: 'ticker_taken', ticker: err.ticker, message: 'That ticker is taken.' });
        return reply;
      }
      if (err instanceof StockNameTakenError) {
        reply.code(409).send({
          error: 'stock_name_taken',
          displayName: err.displayName,
          message: 'That stock name is already in use. Pick a different one.',
        });
        return reply;
      }
      if (err instanceof ProfanityRejectedError) {
        reply.code(400).send({
          error: 'profanity_rejected',
          field: err.field,
          message: 'That name was flagged. Pick something else.',
        });
        return reply;
      }
      if (err instanceof VipRequiredError) {
        reply.code(403).send({
          error: 'vip_required',
          feature: err.feature,
          message: 'VIP required for custom stock branding.',
        });
        return reply;
      }
      if (err instanceof InvalidVipBrandingError) {
        reply.code(400).send({
          error: 'invalid_vip_branding',
          field: err.field,
        });
        return reply;
      }
      if (err instanceof ClanNotFoundError) {
        reply.code(404).send({ error: 'clan_not_found' });
        return reply;
      }
      if (err instanceof ClanDisbandedError) {
        reply.code(410).send({ error: 'clan_disbanded' });
        return reply;
      }
      if (err instanceof NotClanMemberError) {
        reply.code(403).send({ error: 'not_clan_member' });
        return reply;
      }
      throw err;
    }
  });

  app.patch('/api/stocks/:stockId/branding', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const parsed = UpdateBrandingBody.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
    }
    try {
      const stock = await updateStockBranding({
        userId: user.id,
        stockId,
        customColorPrimary: parsed.data.customColorPrimary,
        customColorAccent: parsed.data.customColorAccent,
        customGlyphId: parsed.data.customGlyphId,
        customDescription: parsed.data.customDescription,
        isVerified: parsed.data.isVerified,
      });
      return { stock: toStockDTO(stock) };
    } catch (err) {
      if (err instanceof StockNotFoundError) {
        return reply.code(404).send({ error: 'stock_not_found' });
      }
      if (err instanceof VipRequiredError) {
        return reply.code(403).send({ error: 'vip_required', feature: err.feature });
      }
      if (err instanceof InvalidVipBrandingError) {
        return reply.code(400).send({ error: 'invalid_vip_branding', field: err.field });
      }
      throw err;
    }
  });

  app.post('/api/stocks/:stockId/buy', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const parsed = TradeBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await executeBuy({
        userId: user.id,
        stockId,
        mode: parsed.data.mode,
        amount: parsed.data.amount,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return {
        stock: toStockDTO(result.stock),
        holding: result.holding ? toHoldingDTO(result.holding) : null,
        trade: {
          id: result.trade.id,
          type: result.trade.type,
          shares: result.trade.shares.toString(),
          pricePerShareCents: result.trade.pricePerShareCents.toString(),
          totalCents: result.trade.totalCents.toString(),
          feeCents: result.trade.feeCents.toString(),
        },
        balanceCents: result.newBalanceCents.toString(),
        graduated: result.graduated,
        referralPaid: result.referralPaid,
        winShareEligible: result.winShareEligible,
        realizedPnlCents:
          result.realizedPnlCents !== null ? result.realizedPnlCents.toString() : null,
      };
    } catch (err) {
      return mapTradeError(err, reply);
    }
  });

  app.post('/api/stocks/:stockId/sell', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const parsed = TradeBody.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_body', issues: parsed.error.flatten() });
      return reply;
    }
    try {
      const result = await executeSell({
        userId: user.id,
        stockId,
        mode: parsed.data.mode,
        amount: parsed.data.amount,
        idempotencyKey: parsed.data.idempotencyKey,
      });
      return {
        stock: toStockDTO(result.stock),
        holding: result.holding ? toHoldingDTO(result.holding) : null,
        trade: {
          id: result.trade.id,
          type: result.trade.type,
          shares: result.trade.shares.toString(),
          pricePerShareCents: result.trade.pricePerShareCents.toString(),
          totalCents: result.trade.totalCents.toString(),
          feeCents: result.trade.feeCents.toString(),
        },
        balanceCents: result.newBalanceCents.toString(),
        graduated: result.graduated,
        referralPaid: result.referralPaid,
        winShareEligible: result.winShareEligible,
        realizedPnlCents:
          result.realizedPnlCents !== null ? result.realizedPnlCents.toString() : null,
      };
    } catch (err) {
      return mapTradeError(err, reply);
    }
  });

  // Phase 4 follow-up: views + likes. Both mutate state but stay
  // dirt-cheap (one upsert + one denorm increment). Returning the
  // new state means the client doesn't need a follow-up fetch
  // just to update its UI.
  app.post('/api/stocks/:stockId/view', async (req) => {
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    return recordStockView({ userId: user.id, stockId });
  });

  app.post('/api/stocks/:stockId/like', async (req, reply) => {
    const ok = await requireNotBanned(req, reply);
    if (!ok) return reply;
    const user = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    return toggleStockLike({
      userId: user.id,
      userName: user.username,
      stockId,
    });
  });

  // ----- Read endpoints -----
  // These are authenticated like the rest of /api/* (the auth middleware is
  // global), but they're not user-specific — any signed-in user can browse.
  // Phase 5 will move public stock reads into /api/public/ for SEO.

  app.get('/api/stocks', async (req) => {
    const parsed = ListQuery.parse(req.query);
    const orderBy =
      parsed.sort === 'newest'
        ? { createdAt: 'desc' as const }
        : parsed.sort === 'market_cap'
          ? { cashIn: 'desc' as const }
          : { volume24hCents: 'desc' as const };

    const stocks = await prisma.stock.findMany({
      // Global market list — clan-scoped stocks are filtered out and
      // surface only on /api/clans/:slug/stocks where membership is
      // checked.
      where: { status: { in: ['ACTIVE', 'LISTED'] }, clanId: null },
      orderBy,
      take: parsed.limit + 1,
      ...(parsed.cursor ? { cursor: { id: parsed.cursor }, skip: 1 } : {}),
    });

    const hasMore = stocks.length > parsed.limit;
    const page = hasMore ? stocks.slice(0, parsed.limit) : stocks;
    const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;
    return {
      stocks: page.map(toStockDTO),
      nextCursor,
    };
  });

  app.get('/api/stocks/by-ticker/:ticker', async (req, reply) => {
    const viewer = requireUser(req);
    const { ticker } = req.params as { ticker: string };
    const stock = await prisma.stock.findUnique({ where: { ticker: ticker.toUpperCase() } });
    // Force-deleted stocks 404 even when looked up by their (renamed)
    // ticker — they're not part of the live roster anymore.
    if (!stock || stock.forceDeletedAt !== null) {
      reply.code(404).send({ error: 'stock_not_found' });
      return reply;
    }
    return stockDetailPayload(stock, viewer.id);
  });

  app.get('/api/stocks/:stockId', async (req, reply) => {
    const viewer = requireUser(req);
    const { stockId } = req.params as { stockId: string };
    const stock = await prisma.stock.findUnique({ where: { id: stockId } });
    if (!stock || stock.forceDeletedAt !== null) {
      reply.code(404).send({ error: 'stock_not_found' });
      return reply;
    }
    return stockDetailPayload(stock, viewer.id);
  });

  app.get('/api/stocks/:stockId/price-history', async (req, reply) => {
    requireUser(req);
    const { stockId } = req.params as { stockId: string };
    // Force-deleted stocks 404 their price history too — the chart is
    // pointless once the stock is gone, and the detail page already
    // 404s anyway.
    const guard = await prisma.stock.findUnique({
      where: { id: stockId },
      select: { forceDeletedAt: true },
    });
    if (guard && guard.forceDeletedAt !== null) {
      reply.code(404).send({ error: 'stock_not_found' });
      return reply;
    }
    const parsed = PriceHistoryQuery.safeParse(req.query);
    if (!parsed.success) {
      reply.code(400).send({ error: 'invalid_query', issues: parsed.error.flatten() });
      return reply;
    }
    const stock = await prisma.stock.findUnique({
      where: { id: stockId },
      select: { id: true },
    });
    if (!stock) {
      reply.code(404).send({ error: 'stock_not_found' });
      return reply;
    }
    const result = await loadPriceHistoryCandles(stock.id, parsed.data.range);
    // Short shared cache: chart panels poll this endpoint and the bucketed
    // output is deterministic for a given (stockId, range) within 5s. The
    // browser just gets a soft stale-while-revalidate window.
    reply.header('cache-control', 'public, max-age=5, stale-while-revalidate=10');
    return result;
  });
}

const PriceHistoryQuery = z.object({
  range: z.enum(['1m', '5m', '15m', '1h', '4h', '1d', 'all']).default('5m'),
});

export type ChartRange = z.infer<typeof PriceHistoryQuery>['range'];

/**
 * One OHLC bucket. All numeric fields are in DOLLARS as JS Numbers
 * (sub-penny precision preserved by computing prices via curve replay,
 * not from `Trade.pricePerShareCents` which is integer-cents only and
 * quantizes a true $0.0367 fill to 4¢ on disk).
 */
type Candle = {
  time: number; // unix seconds, bucket start
  open: number;
  high: number;
  low: number;
  close: number;
  /** Total cash traded in this bucket, in dollars. */
  volume: number;
};

/**
 * Pump.fun-style timeframes. Bucket size matches the label literally
 * (1m label → 60s buckets). NO windowing — every range returns ALL
 * populated buckets across the stock's full lifetime. Empty buckets
 * between populated ones are never emitted, so the chart packs
 * candles adjacently without time gaps regardless of bucket size.
 *
 * Per-range cache TTL: medium-frequency timeframes (1m / 15m / 4h)
 * burn 30s; fast-moving views (5m / 1h / 1d / all) burn 5s so
 * timeframe switches feel fresh.
 */
const RANGE_CONFIG: Record<ChartRange, { bucketSeconds: number; cacheTtlMs: number }> = {
  '1m': { bucketSeconds: 60, cacheTtlMs: 30_000 },
  '5m': { bucketSeconds: 5 * 60, cacheTtlMs: 5_000 },
  '15m': { bucketSeconds: 15 * 60, cacheTtlMs: 30_000 },
  '1h': { bucketSeconds: 60 * 60, cacheTtlMs: 5_000 },
  '4h': { bucketSeconds: 4 * 60 * 60, cacheTtlMs: 30_000 },
  '1d': { bucketSeconds: 24 * 60 * 60, cacheTtlMs: 5_000 },
  // ALL bucketSeconds is OVERRIDDEN at request time by
  // pickAdaptiveBucketSeconds — the value here is just a placeholder.
  all: { bucketSeconds: 60, cacheTtlMs: 30_000 },
};

/**
 * Pick a bucket size for the ALL view that fits ~ALL_TARGET_CANDLE_COUNT
 * candles end-to-end across the stock's lifespan. Bucket values are
 * deliberately OFFSET from the fixed-timeframe buttons (60 / 300 / 900
 * / 3600 / 14400 / 86400) so ALL never coincides with 1m / 5m / 15m /
 * 1h / 4h / 1d — even at the boundary span where rounding would land
 * on a clean value. Reads cleanly on the X-axis tickMarkFormatter.
 */
const ALL_TARGET_CANDLE_COUNT = 80;
const ALL_NICE_BUCKETS = [
  30, // 30s
  45, // 45s
  90, // 1.5m
  180, // 3m
  240, // 4m
  450, // 7.5m
  600, // 10m
  1200, // 20m
  1800, // 30m
  2700, // 45m
  5400, // 1.5h
  7200, // 2h
  10_800, // 3h
  21_600, // 6h
  32_400, // 9h
  43_200, // 12h
  64_800, // 18h
  129_600, // 1.5d
  172_800, // 2d
  259_200, // 3d
  432_000, // 5d
];

function pickAdaptiveBucketSeconds(spanSeconds: number): number {
  // ALL_NICE_BUCKETS is a non-empty const array — [0] and the
  // last element are statically known to exist. The `??` fallback
  // is unreachable at runtime; it's there to satisfy
  // noUncheckedIndexedAccess + the no-non-null-assertion lint.
  if (spanSeconds <= 0) return ALL_NICE_BUCKETS[0] ?? 60;
  const raw = spanSeconds / ALL_TARGET_CANDLE_COUNT;
  for (const candidate of ALL_NICE_BUCKETS) {
    if (candidate >= raw) return candidate;
  }
  return ALL_NICE_BUCKETS[ALL_NICE_BUCKETS.length - 1] ?? 60;
}

type PriceHistoryResult = { candles: Candle[]; bucketSeconds: number };
const PRICE_HISTORY_CACHE = new Map<string, { expires: number; result: PriceHistoryResult }>();

/**
 * Sub-penny OHLC + volume candles. Computed by replaying every trade
 * for the stock from the start, maintaining cumulative cashIn /
 * sharesOut, and computing `priceCentiCents(...)` BEFORE and AFTER
 * each trade so OHLC follows the standard convention (open = price
 * entering the bucket, close = price leaving the bucket). Sending
 * `Trade.pricePerShareCents` directly was the bug producing flat
 * candles — that field is integer-cents and quantizes sub-cent fills
 * to whole-cent values on disk.
 *
 * No carryover fill — empty buckets are simply absent from the
 * response. The chart auto-spaces real candles across its time axis.
 */
export async function loadPriceHistoryCandles(
  stockId: string,
  range: ChartRange,
): Promise<PriceHistoryResult> {
  const cacheKey = `${stockId}:${range}`;
  const now = Date.now();
  const cached = PRICE_HISTORY_CACHE.get(cacheKey);
  if (cached && cached.expires > now) return cached.result;

  const cfg = RANGE_CONFIG[range];

  // Replay every trade from the stock's beginning to compute the
  // sub-penny curve price before AND after each one. Cheaper than a
  // schema migration; cached per (stockId, range) so the heavy fetch
  // only fires on cold reads.
  const allTrades = await prisma.trade.findMany({
    where: { stockId },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true, totalCents: true, shares: true, type: true },
  });

  let cumCashIn = 0n;
  let cumSharesOut = 0n;
  type Enriched = { time: number; preCC: bigint; postCC: bigint; volumeCents: bigint };
  const enriched: Enriched[] = [];
  for (const t of allTrades) {
    const preCC = priceCentiCents(cumCashIn, cumSharesOut);
    if (t.type === 'BUY') {
      cumCashIn += t.totalCents;
      cumSharesOut += t.shares;
    } else {
      cumCashIn -= t.totalCents;
      cumSharesOut -= t.shares;
    }
    enriched.push({
      time: Math.floor(t.createdAt.getTime() / 1000),
      preCC,
      postCC: priceCentiCents(cumCashIn, cumSharesOut),
      volumeCents: t.totalCents,
    });
  }

  // ALL uses adaptive bucketSeconds (sized to the stock's full
  // lifespan) so the view always lands at ~100 candles with proper
  // wicks. Other ranges use the configured static bucket size. No
  // windowing — every populated bucket across the stock's lifetime
  // is emitted; the client packs them adjacently and shows real
  // timestamps via the X-axis tickMarkFormatter.
  let bucketSeconds = cfg.bucketSeconds;
  if (range === 'all' && allTrades.length > 0) {
    // We just guarded `allTrades.length > 0`, so [0] is defined.
    // biome-ignore lint/style/noNonNullAssertion: bounds-checked above
    const firstTradeMs = allTrades[0]!.createdAt.getTime();
    const spanSeconds = (now - firstTradeMs) / 1000;
    bucketSeconds = pickAdaptiveBucketSeconds(spanSeconds);
  }
  const candles = bucketCandles(enriched, bucketSeconds);
  const result: PriceHistoryResult = { candles, bucketSeconds };

  PRICE_HISTORY_CACHE.set(cacheKey, { result, expires: now + cfg.cacheTtlMs });
  return result;
}

/**
 * Group enriched trades (pre + post sub-penny prices + cash volume)
 * into OHLC + volume buckets. Open = first trade's PRE-trade price
 * (the curve state entering the bucket); close = last trade's
 * POST-trade price (the curve state leaving the bucket); high/low =
 * max/min of all pre + post prices in the bucket; volume = sum of
 * cash. Output is in DOLLARS (JS Number).
 *
 * Buckets with no trades are absent — no synthetic carryover. ALL
 * timeframe uses bucketSeconds=1, so each second of activity becomes
 * one candle (multi-trade seconds collapse to a single OHLC bar
 * because lightweight-charts requires unique times per data point).
 */
function bucketCandles(
  enriched: Array<{ time: number; preCC: bigint; postCC: bigint; volumeCents: bigint }>,
  bucketSeconds: number,
): Candle[] {
  const out: Candle[] = [];
  type Acc = {
    time: number;
    openCC: bigint;
    highCC: bigint;
    lowCC: bigint;
    closeCC: bigint;
    volumeCents: bigint;
  };
  let current: Acc | null = null;
  for (const e of enriched) {
    const bucketStart = Math.floor(e.time / bucketSeconds) * bucketSeconds;
    if (!current || current.time !== bucketStart) {
      if (current) out.push(toCandleDollars(current));
      current = {
        time: bucketStart,
        openCC: e.preCC,
        highCC: e.preCC > e.postCC ? e.preCC : e.postCC,
        lowCC: e.preCC < e.postCC ? e.preCC : e.postCC,
        closeCC: e.postCC,
        volumeCents: e.volumeCents,
      };
    } else {
      if (e.preCC > current.highCC) current.highCC = e.preCC;
      if (e.postCC > current.highCC) current.highCC = e.postCC;
      if (e.preCC < current.lowCC) current.lowCC = e.preCC;
      if (e.postCC < current.lowCC) current.lowCC = e.postCC;
      current.closeCC = e.postCC;
      current.volumeCents += e.volumeCents;
    }
  }
  if (current) out.push(toCandleDollars(current));
  return out;
}

function toCandleDollars(b: {
  time: number;
  openCC: bigint;
  highCC: bigint;
  lowCC: bigint;
  closeCC: bigint;
  volumeCents: bigint;
}): Candle {
  // 1 centi-cent = $0.0001 → divide by 10_000 for dollars.
  return {
    time: b.time,
    open: Number(b.openCC) / 10_000,
    high: Number(b.highCC) / 10_000,
    low: Number(b.lowCC) / 10_000,
    close: Number(b.closeCC) / 10_000,
    volume: Number(b.volumeCents) / 100,
  };
}

async function stockDetailPayload(stock: Stock, viewerUserId: string) {
  // Top 10 holders by share count, plus a flag for any non-creator holding > 20%.
  // Phase 2.6 reset Fix 7: pull `isDeleted` so we can substitute the tombstone
  // username in any user-facing list. Trade rows from a deleted user stay
  // visible in the historical record but render as `@deleted`.
  // Phase 2.6.2 Fixes 2 + 3: cap server-side payload to 50 each. Client
  // renders inside a fixed-height scrollable container so the page itself
  // never grows unbounded. 50 is plenty of depth for a recently-traded
  // feed; Phase 3's live updates can revisit this once Socket.IO is in.
  const [topHoldings, recentTrades, creator, viewerHolding, isTrending, viewerLike] =
    await Promise.all([
      prisma.holding.findMany({
        where: { stockId: stock.id },
        orderBy: { shares: 'desc' },
        take: 50,
        include: {
          user: {
            select: {
              id: true,
              username: true,
              isDeleted: true,
              ...USER_COSMETICS_SELECT,
            },
          },
        },
      }),
      prisma.trade.findMany({
        where: { stockId: stock.id },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: {
          user: {
            select: {
              id: true,
              username: true,
              isDeleted: true,
              ...USER_COSMETICS_SELECT,
            },
          },
        },
      }),
      prisma.user.findUnique({
        where: { id: stock.creatorId },
        select: {
          id: true,
          username: true,
          isDeleted: true,
          ...USER_COSMETICS_SELECT,
        },
      }),
      prisma.holding.findUnique({
        where: { userId_stockId: { userId: viewerUserId, stockId: stock.id } },
      }),
      // Phase 4: trending boost — set membership against the cached
      // top-5%-by-24h-cashflow Set in the discovery service. ~free
      // when the cache is warm; refreshes itself every 60s.
      isStockTrending(stock.id),
      // Phase 4 follow-up: viewer's own like state. Powers the
      // filled-vs-outline heart on the stock detail page without a
      // follow-up fetch.
      prisma.stockLike.findUnique({
        where: { userId_stockId: { userId: viewerUserId, stockId: stock.id } },
        select: { id: true },
      }),
    ]);

  // Denominator MUST be TOTAL_SUPPLY, not stock.sharesOut — the 20%
  // concentration warning is written against TOTAL_SUPPLY server-side,
  // so the percentages users see have to match. Using sharesOut would
  // show "100%" the instant the creator buys $500 of a fresh stock.
  const top = topHoldings.map((h) => ({
    userId: h.userId,
    username: tombstoneUsername(h.user),
    shares: h.shares.toString(),
    pctOfSupply: Number((h.shares * 10_000n) / TOTAL_SUPPLY) / 100,
    isCreator: h.userId === stock.creatorId,
    ...(h.user.isDeleted ? TOMBSTONE_COSMETICS : toUserCosmetics(h.user)),
  }));
  const concentrationWarning = top.some((h) => !h.isCreator && h.pctOfSupply >= 20);

  // Phase 2.5.4 Fix 4: since-launch % is computed in centi-cents on both
  // sides so sub-penny moves on early-curve stocks aren't rounded into
  // 0.00%. The previous integer-cents comparison silently collapsed real
  // movement (e.g. $0.0305 → $0.0313) because both rounded to the same
  // integer cent. The "launch price" itself is a deterministic constant —
  // every stock starts at the same curve point after the $500 creator
  // buy-in, so we don't need to read PriceHistory for it.
  const STOCK_AGE_FOR_24H_BASELINE_MS = 24 * 60 * 60 * 1000;
  const since = new Date(Date.now() - STOCK_AGE_FOR_24H_BASELINE_MS);
  const stockOldEnough = Date.now() - stock.createdAt.getTime() >= STOCK_AGE_FOR_24H_BASELINE_MS;

  const currentPriceCentiCents = priceCentiCents(stock.cashIn, stock.sharesOut);
  const launchSharesOut = sharesForCash(0n, 0n, CREATOR_INITIAL_BUYIN_CENTS);
  const launchPriceCentiCents = priceCentiCents(CREATOR_INITIAL_BUYIN_CENTS, launchSharesOut);
  // Spec asks for `priceAtLaunchCents` in the response (integer cents),
  // useful for any client that wants to derive its own pct.
  const priceAtLaunchCents = priceCents(CREATOR_INITIAL_BUYIN_CENTS, launchSharesOut);

  let priceChangePct = 0;
  let priceChangeWindow: 'since_launch' | '24h' = 'since_launch';

  if (stockOldEnough) {
    // 24h baseline: pull the oldest PriceHistory row from at least 24h ago.
    // PriceHistory only stores integer cents, so promote both sides into
    // centi-cents for a consistent precision floor.
    const baselineRow = await prisma.priceHistory.findFirst({
      where: { stockId: stock.id, timestamp: { lte: since } },
      orderBy: { timestamp: 'desc' },
    });
    if (baselineRow && baselineRow.priceCents > 0n) {
      priceChangeWindow = '24h';
      const baselineCC = baselineRow.priceCents * 100n;
      priceChangePct = Number(((currentPriceCentiCents - baselineCC) * 10_000n) / baselineCC) / 100;
    }
  } else if (launchPriceCentiCents > 0n) {
    priceChangeWindow = 'since_launch';
    priceChangePct =
      Number(((currentPriceCentiCents - launchPriceCentiCents) * 10_000n) / launchPriceCentiCents) /
      100;
  }

  return {
    stock: toStockDTO(stock),
    creator: creator
      ? {
          id: creator.id,
          username: tombstoneUsername(creator),
          ...(creator.isDeleted ? TOMBSTONE_COSMETICS : toUserCosmetics(creator)),
        }
      : null,
    topHolders: top,
    concentrationWarning,
    recentTrades: recentTrades.map((t) => ({
      ...toTradeDTO(t),
      username: tombstoneUsername(t.user),
      ...(t.user.isDeleted ? TOMBSTONE_COSMETICS : toUserCosmetics(t.user)),
    })),
    priceChangePct,
    priceChangeWindow,
    priceAtLaunchCents: priceAtLaunchCents.toString(),
    marketCapCents: marketCapCents(stock.cashIn, stock.sharesOut).toString(),
    viewerHolding: viewerHolding ? toHoldingDTO(viewerHolding) : null,
    isTrending,
    viewerLiked: viewerLike !== null,
  };
}

/**
 * Phase 2.6 reset Fix 7: render deleted users as `deleted` in any list a
 * regular user sees. Trades and holdings keep their userId so admin tools
 * can still trace them, but display names get the tombstone.
 */
function tombstoneUsername(u: { username: string; isDeleted: boolean }): string {
  return u.isDeleted ? 'deleted' : u.username;
}

function mapTradeError(err: unknown, reply: import('fastify').FastifyReply) {
  if (err instanceof StockNotFoundError) {
    reply.code(404).send({ error: 'stock_not_found' });
    return reply;
  }
  if (err instanceof StockNotTradableError) {
    reply.code(423).send({ error: 'stock_not_tradable', status: err.status });
    return reply;
  }
  if (err instanceof InsufficientBalanceError) {
    reply.code(402).send({
      error: 'insufficient_balance',
      haveCents: err.currentCents.toString(),
      needCents: err.requestedCents.toString(),
    });
    return reply;
  }
  if (err instanceof InsufficientHoldingError) {
    reply.code(400).send({
      error: 'insufficient_holding',
      currentShares: err.currentShares.toString(),
      requestedShares: err.requestedShares.toString(),
    });
    return reply;
  }
  if (err instanceof InsufficientSellableValueError) {
    const dollars = Number(err.maxSellableCents) / 100;
    reply.code(400).send({
      error: 'INSUFFICIENT_SELLABLE_VALUE',
      message: `You can only sell $${dollars.toFixed(2)} worth at the current price.`,
      maxSellableCents: err.maxSellableCents.toString(),
    });
    return reply;
  }
  if (err instanceof MinTradeError) {
    reply.code(400).send({
      error: 'min_trade_below',
      attemptedCents: err.attemptedCents.toString(),
      minCents: err.minCents.toString(),
      message: 'Minimum trade is $1.00.',
    });
    return reply;
  }
  throw err;
}
