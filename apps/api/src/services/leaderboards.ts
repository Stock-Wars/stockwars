import {
  CREATOR_INITIAL_BUYIN_CENTS,
  cashForShares,
  priceCentiCents,
  sharesForCash,
} from '@stockwars/config';
import type { PrestigeTier } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { recordEngagement } from '../lib/engagement.js';
import { prisma } from '../lib/prisma.js';
import { weekStart } from '../lib/time-buckets.js';
import {
  TOMBSTONE_COSMETICS,
  USER_COSMETICS_SELECT,
  toUserCosmetics,
} from '../lib/user-cosmetics.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import { type LeaderboardRankKind, notifyLeaderboardRank } from './notifications.js';

/**
 * Phase 4 — leaderboards.
 *
 * Reads only. The trade service is the source of truth for all the
 * underlying tables (Holding for net worth, RealizedPnl for weekly
 * P&L, StockTradeWindow for weekly stock volume).
 *
 * Cache: in-memory, 60s TTL on live boards. Same pattern as the
 * price-history cache in routes/stocks.ts. Invalidation is purely
 * passive — at scale push-invalidation on every trade is a thundering
 * herd; 60s staleness on a leaderboard is fine.
 *
 * Ranks are computed (not stored). Adding a `rank` column anywhere
 * would create cascade-update problems whenever any contributing
 * metric moves.
 */

const LIVE_TTL_MS = 60_000;
const HARD_LIMIT = 100;
const TOP_N_FOR_MILESTONE = 10;

type CacheEntry<T> = { result: T; expires: number };
const CACHE = new Map<string, CacheEntry<unknown>>();

function readCache<T>(key: string): T | null {
  const e = CACHE.get(key);
  if (!e) return null;
  if (e.expires <= Date.now()) {
    CACHE.delete(key);
    return null;
  }
  return e.result as T;
}

function writeCache<T>(key: string, result: T, ttlMs: number): T {
  CACHE.set(key, { result, expires: Date.now() + ttlMs });
  return result;
}

export type TraderRow = {
  rank: number;
  userId: string;
  username: string;
  netWorthCents: string;
  /**
   * Net worth gain over the current week
   * (currentNetWorth - snapshotted-at-week-start netWorth).
   * Null on the all-time board where the concept doesn't apply.
   * Populated on the weekly board, signed (negative = lost money
   * this week). Rounding floor: 0n for users with no snapshot
   * yet — first read of the weekly board lazily takes a snapshot.
   */
  weekGainCents: string | null;
  // Phase 7 follow-on: cosmetic + prestige plumbing.
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  prestigeBadges: PrestigeTier[];
  equippedBadge: PrestigeTier | null;
  effectiveBadge: PrestigeTier | null;
};

export type CreatorRow = {
  rank: number;
  userId: string;
  username: string;
  /**
   * Total cash flowing through the creator's stocks for the
   * requested period. The field name is intentionally period-
   * neutral — the period that produced it is implicit in the
   * request (`?period=all_time` vs `?period=weekly`).
   */
  cashInCents: string;
  stocksCount: number;
  /**
   * One representative stock per creator — the one with the most
   * weekly cashflow if any of their stocks have traded this week,
   * otherwise their most recently created stock. Lets the row
   * display "$TICKER · Display name · $price" without the client
   * doing a follow-up fetch per creator.
   */
  topStock: {
    ticker: string;
    displayName: string;
    /** Centi-cents — feed straight into formatPrice. */
    priceCentiCents: string;
  } | null;
  // Phase 7 follow-on: cosmetic + prestige plumbing.
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  prestigeBadges: PrestigeTier[];
  equippedBadge: PrestigeTier | null;
  effectiveBadge: PrestigeTier | null;
};

export type StockRow = {
  rank: number;
  stockId: string;
  ticker: string;
  displayName: string;
  /**
   * Total cash traded on this stock for the requested period. The
   * field name is period-neutral — the period producing the value
   * is implicit in the request (`?period=all_time` vs `?period=weekly`).
   */
  volumeCents: string;
  /**
   * Centi-cents (1 unit = $0.0001). The integer-cents form
   * collapses sub-penny price differences (two distinct prices
   * around 4¢ both rounded to "$0.04"); centi-cents preserves
   * 4-decimal-dollar precision for the formatPrice ladder.
   */
  currentPriceCentiCents: string;
  /**
   * Price change in basis points over the requested period:
   *   - weekly:    bps vs the latest PriceHistory row before
   *                weekStart() (or the curve-derived launch price
   *                for fresh stocks).
   *   - all_time:  bps vs the curve-derived launch price (matches
   *                the stock-detail page's "since launch").
   *
   * Always populated for stocks with a usable baseline; falls
   * back to 0 if the math would divide by zero. Negative values
   * indicate a loss for the period.
   */
  gainBps: number | null;
  /** Cosmetics for the leaderboard tile — VIP-uploaded image or
   *  the curated color pair the StockImage renders from. */
  customImageUrl: string | null;
  customColorPrimary: string | null;
  customColorAccent: string | null;
};

export type LeaderboardPeriod = 'all_time' | 'weekly';

export type ClanRow = {
  rank: number;
  clanId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  memberCount: number;
  /** Sum across every clan member of (cashBalance + curve-priced holdings).
   *  String-encoded BigInt cents so the JSON survives serialization. */
  totalNetWorthCents: string;
};

export type ClanLeaderboardSort = 'members' | 'networth';

/**
 * Stock leaderboard direction. `gainers` = sort high-to-low on
 * the period's signal (price for all_time, weekly bps for weekly).
 * `losers` = same signal, sorted low-to-high — biggest drops lead.
 * Direction is independent of period so "all_time losers" reads
 * as "lowest current price"; less interesting than weekly losers
 * but kept for symmetry.
 */
export type LeaderboardDirection = 'gainers' | 'losers';

/**
 * Top traders. all_time → ranked by current net worth (cash + sum of
 * holding share values priced through the curve). weekly → ranked by
 * sum of RealizedPnl.amountCents bucketed into the current week.
 *
 * `clampLimit` makes 100 the absolute server-side ceiling — a hostile
 * client can't request the entire user table.
 */
export async function topTraders(args: {
  period: LeaderboardPeriod;
  limit: number;
  offset: number;
}): Promise<TraderRow[]> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const cacheKey = `traders:${args.period}:${limit}:${offset}`;
  const cached = readCache<TraderRow[]>(cacheKey);
  if (cached) return cached;

  const rows =
    args.period === 'all_time'
      ? await computeAllTimeTraders(limit, offset)
      : await computeWeeklyTraders(limit, offset);

  // Background fan-out — milestones + bell notifications do NOT
  // block the response. The engagement helper is idempotent and the
  // notification helper dedupes per (recipient, kind, week), so
  // racing fan-outs can't double-fire.
  //
  // Critically: only fire when offset === 0. A paginated request
  // (offset > 0) returns ranks 11+, NOT the global top 10 — firing
  // on those would notify the wrong people about the wrong rank.
  // We use `r.rank` (the row's authoritative rank, which already
  // accounts for offset) rather than the array index so the
  // notification text matches what the user sees on the board.
  if (offset === 0) {
    const topRows = rows.filter((r) => r.rank <= TOP_N_FOR_MILESTONE);
    void fireFirstLeaderboardAppearance(
      topRows.map((r) => ({
        userId: r.userId,
        rank: r.rank,
        kind: 'LEADERBOARD_RANK_TRADER',
      })),
    );
    void fireLeaderboardRankNotifications(
      topRows.map((r) => ({
        recipientUserId: r.userId,
        rank: r.rank,
        kind: 'LEADERBOARD_RANK_TRADER',
        periodLabel: args.period === 'weekly' ? 'this week' : 'all time',
        preview: `You're #${r.rank} on the traders board ${args.period === 'weekly' ? 'this week' : 'all time'}.`,
      })),
    );
  }

  return writeCache(cacheKey, rows, LIVE_TTL_MS);
}

/**
 * Top creators. Per-creator sum of cash flowing through their
 * stocks for the requested period. Reads directly from the Trade
 * audit log (the source of truth) so this works for trades that
 * landed before Phase 4 shipped — those don't have
 * StockTradeWindow rows but they DO have Trade rows.
 *
 * Pads the result with EVERY user who has ever created a stock,
 * even if they have $0 cashflow in the period — the user wants
 * to see the full creator roster, not just current-period
 * movers. Padding is sorted by stocks count desc (active creators
 * with 0 cashflow above one-time creators).
 *
 * Each row carries a representative `topStock` so the UI can
 * show "$TICKER · display name · price" inline.
 */
export async function topCreators(args: {
  period: LeaderboardPeriod;
  limit: number;
  offset: number;
}): Promise<CreatorRow[]> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const cacheKey = `creators:${args.period}:${limit}:${offset}`;
  const cached = readCache<CreatorRow[]>(cacheKey);
  if (cached) return cached;

  // Period-neutral: weekly clamps to current week, all-time has
  // no createdAt floor.
  const tradeWhere = args.period === 'weekly' ? { createdAt: { gte: weekStart() } } : {};
  const trades = await prisma.trade.findMany({
    where: tradeWhere,
    select: {
      totalCents: true,
      stockId: true,
      stock: { select: { id: true, creatorId: true } },
    },
  });

  // Per-stock cashflow for the period — used both to pick the
  // creator's "top stock" and to compute their per-creator sum.
  const stockCash = new Map<string, bigint>();
  for (const t of trades) {
    stockCash.set(t.stockId, (stockCash.get(t.stockId) ?? 0n) + t.totalCents);
  }

  // ALL users who have ever created a stock — gives us the full
  // roster to pad the leaderboard with. Phase 6 follow-up: exclude
  // force-deleted stocks so the creators board doesn't list a
  // creator under their now-removed stock's renamed ticker.
  const allCreatorStocks = await prisma.stock.findMany({
    where: {
      creator: { isDeleted: false, isBanned: false },
      forceDeletedAt: null,
      // Top-creators board is a global ranking — clan-scoped stocks
      // shouldn't pad a creator's cashflow on a board that public
      // viewers can't reach those stocks from.
      clanId: null,
    },
    select: {
      id: true,
      ticker: true,
      displayName: true,
      cashIn: true,
      sharesOut: true,
      creatorId: true,
      createdAt: true,
    },
  });
  if (allCreatorStocks.length === 0) return writeCache(cacheKey, [], LIVE_TTL_MS);

  type Bucket = {
    sum: bigint;
    stockIds: Set<string>;
    stocks: typeof allCreatorStocks;
  };
  const byCreator = new Map<string, Bucket>();
  for (const s of allCreatorStocks) {
    let b = byCreator.get(s.creatorId);
    if (!b) {
      b = { sum: 0n, stockIds: new Set<string>(), stocks: [] };
      byCreator.set(s.creatorId, b);
    }
    b.stockIds.add(s.id);
    b.stocks.push(s);
    b.sum += stockCash.get(s.id) ?? 0n;
  }

  // Sort: cashflow desc, ties broken by stocks count desc, then
  // by lexicographic userId for stability.
  const ranked = [...byCreator.entries()]
    .map(([userId, b]) => ({
      userId,
      sum: b.sum,
      stocks: b.stocks,
      stocksCount: b.stockIds.size,
    }))
    .sort((a, b) => {
      if (a.sum !== b.sum) return b.sum > a.sum ? 1 : -1;
      if (a.stocksCount !== b.stocksCount) return b.stocksCount - a.stocksCount;
      return a.userId.localeCompare(b.userId);
    });

  const slice = ranked.slice(offset, offset + limit);
  if (slice.length === 0) return writeCache(cacheKey, [], LIVE_TTL_MS);

  const users = await prisma.user.findMany({
    where: { id: { in: slice.map((r) => r.userId) } },
    select: {
      id: true,
      username: true,
      isDeleted: true,
      ...USER_COSMETICS_SELECT,
    },
  });
  const userById = new Map(users.map((u) => [u.id, u]));

  const rows: CreatorRow[] = slice.map((r, i) => {
    const u = userById.get(r.userId);
    // Top stock: most cashflow in period if any, else most recently
    // created. Picking deterministically so a tied creator doesn't
    // flicker between stocks across cache refreshes.
    const top = [...r.stocks].sort((a, b) => {
      const va = stockCash.get(a.id) ?? 0n;
      const vb = stockCash.get(b.id) ?? 0n;
      if (va !== vb) return vb > va ? 1 : -1;
      return b.createdAt.getTime() - a.createdAt.getTime();
    })[0];
    return {
      rank: offset + i + 1,
      userId: r.userId,
      username: u ? (u.isDeleted ? 'deleted' : u.username) : 'deleted',
      cashInCents: r.sum.toString(),
      stocksCount: r.stocksCount,
      topStock: top
        ? {
            ticker: top.ticker,
            displayName: top.displayName,
            priceCentiCents: priceCentiCents(top.cashIn, top.sharesOut).toString(),
          }
        : null,
      ...(u && !u.isDeleted ? toUserCosmetics(u) : TOMBSTONE_COSMETICS),
    };
  });

  // Same offset-gate + r.rank treatment as topTraders — see the
  // comment there for the bug this prevents. Notifications only
  // fire for the weekly board: an "all-time creators" rank is
  // ambient state, not a moment to nudge about.
  if (offset === 0 && args.period === 'weekly') {
    const topCreatorRows = rows.filter((r) => r.rank <= TOP_N_FOR_MILESTONE);
    void fireFirstLeaderboardAppearance(
      topCreatorRows.map((r) => ({
        userId: r.userId,
        rank: r.rank,
        kind: 'LEADERBOARD_RANK_CREATOR',
      })),
    );
    void fireLeaderboardRankNotifications(
      topCreatorRows.map((r) => ({
        recipientUserId: r.userId,
        rank: r.rank,
        kind: 'LEADERBOARD_RANK_CREATOR',
        periodLabel: 'this week',
        preview: `You're #${r.rank} on the creators board this week.`,
      })),
    );
  }
  return writeCache(cacheKey, rows, LIVE_TTL_MS);
}

/**
 * Unified Stocks leaderboard. ONE ranking that combines two
 * signals into a composite score:
 *
 *     sortKey = currentPriceCC + gainBps
 *
 * Both terms live in roughly comparable magnitudes (cents-per-share
 * in centi-cents AND basis points BOTH read like "1 percent ≈ 100
 * units"), so adding them lets expensive stocks AND big gainers
 * both surface to the top without one signal drowning the other.
 * Losers naturally sort lower because their bps contribution is
 * negative. Tie-break stays createdAt desc.
 *
 * `period` controls the gain baseline:
 *   - weekly:    bps measured vs latest PriceHistory before weekStart
 *                (or the curve-derived launch price for fresh stocks).
 *   - all_time:  bps measured vs the curve-derived launch price —
 *                "since launch" matches the stock-detail page.
 *
 * `direction` is accepted for transport compatibility but treated
 * as a no-op now that gainers/losers/priciest are folded into one
 * tab on the UI.
 */
export async function topStocks(args: {
  period: LeaderboardPeriod;
  direction?: LeaderboardDirection;
  limit: number;
  offset: number;
}): Promise<StockRow[]> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const cacheKey = `stocks:${args.period}:${limit}:${offset}`;
  const cached = readCache<StockRow[]>(cacheKey);
  if (cached) return cached;

  const allStocks = await prisma.stock.findMany({
    // Top stocks board ranks the global market only — clan-scoped
    // stocks live on per-clan boards (services/clans + extra
    // leaderboard categories).
    where: { status: { in: ['ACTIVE', 'LISTED'] }, clanId: null },
  });
  if (allStocks.length === 0) return writeCache(cacheKey, [], LIVE_TTL_MS);

  // Always carry weekly volume so the row footer still makes sense.
  const since = weekStart();
  const weeklyGrouped = await prisma.trade.groupBy({
    by: ['stockId'],
    where: { createdAt: { gte: since } },
    _sum: { totalCents: true },
  });
  const weeklyVolByStock = new Map(weeklyGrouped.map((w) => [w.stockId, w._sum.totalCents ?? 0n]));

  type Ranked = {
    stock: (typeof allStocks)[number];
    /** Current spot price in centi-cents. */
    currentCC: bigint;
    /** Composite sort key (price + bps), bigint for stable sorting. */
    sortKey: bigint;
    /** Period-specific price change in basis points. */
    gainBps: number | null;
  };

  // Both periods use the same composite (currentPriceCC + gainBps).
  // Only the baseline differs:
  //   - all_time → curve-derived launch price (deterministic).
  //   - weekly   → latest PriceHistory before weekStart, falling
  //                back to launch for fresh stocks (avoids the
  //                integer-cent rounding distortion on sub-penny
  //                launches that made fresh-stock bps look ~22%
  //                more negative than reality).
  const launchCC = computeLaunchPriceCC();
  const ranked: Ranked[] =
    args.period === 'all_time'
      ? allStocks.map((s) => {
          const currentCC = priceCentiCents(s.cashIn, s.sharesOut);
          if (launchCC <= 0n) {
            return { stock: s, currentCC, sortKey: currentCC, gainBps: 0 };
          }
          const bps = ((currentCC - launchCC) * 10_000n) / launchCC;
          return {
            stock: s,
            currentCC,
            sortKey: currentCC + bps,
            gainBps: Number(bps),
          };
        })
      : await Promise.all(
          allStocks.map(async (s) => {
            const baseline = await prisma.priceHistory.findFirst({
              where: { stockId: s.id, timestamp: { lte: since } },
              orderBy: { timestamp: 'desc' },
              select: { priceCents: true },
            });
            const currentCC = priceCentiCents(s.cashIn, s.sharesOut);
            const baselineCC =
              baseline && baseline.priceCents > 0n ? baseline.priceCents * 100n : launchCC;
            if (baselineCC <= 0n) {
              return { stock: s, currentCC, sortKey: currentCC, gainBps: 0 };
            }
            const bps = ((currentCC - baselineCC) * 10_000n) / baselineCC;
            return {
              stock: s,
              currentCC,
              sortKey: currentCC + bps,
              gainBps: Number(bps),
            };
          }),
        );

  // Sort by composite sortKey desc; tie-break createdAt desc.
  const sorted = [...ranked].sort((a, b) => {
    if (a.sortKey !== b.sortKey) return b.sortKey > a.sortKey ? 1 : -1;
    return b.stock.createdAt.getTime() - a.stock.createdAt.getTime();
  });

  const slice = sorted.slice(offset, offset + limit);
  const rows: StockRow[] = slice.map((entry, i) => ({
    rank: offset + i + 1,
    stockId: entry.stock.id,
    ticker: entry.stock.ticker,
    displayName: entry.stock.displayName,
    volumeCents: (weeklyVolByStock.get(entry.stock.id) ?? 0n).toString(),
    currentPriceCentiCents: entry.currentCC.toString(),
    gainBps: entry.gainBps,
    customImageUrl: entry.stock.customImageUrl,
    customColorPrimary: entry.stock.customColorPrimary,
    customColorAccent: entry.stock.customColorAccent,
  }));

  // Fan out a "your stock is on the leaderboard" notification to
  // each top-10 stock's creator. Background — doesn't block the
  // response. Dedup is per (creator, kind, stockId, week); the
  // helper UPDATES the preview when it dedupes so the rank text
  // stays current as the board reorders. Gated on offset === 0
  // because the global top-10 only appears in the first page.
  // Weekly-only: an "all-time stocks" rank is ambient state, not
  // a moment to nudge about. Preview uses `displayName` (the
  // meme/identity), not $ticker, since users think of their stock
  // by its name.
  if (offset === 0 && args.period === 'weekly') {
    const top10 = sorted.slice(0, TOP_N_FOR_MILESTONE);
    void fireLeaderboardRankNotifications(
      top10.map((entry, i) => ({
        recipientUserId: entry.stock.creatorId,
        rank: i + 1,
        kind: 'LEADERBOARD_RANK_STOCK',
        periodLabel: 'this week',
        stockId: entry.stock.id,
        stockTicker: entry.stock.ticker,
        preview: `${entry.stock.displayName} is #${i + 1} on the stocks board this week.`,
      })),
    );
  }

  return writeCache(cacheKey, rows, LIVE_TTL_MS);
}

/**
 * Net worth = cash balance + sum of `cashForShares(...)` per holding.
 *
 * `cashForShares` is the bonding-curve sell-out value (what the user
 * would actually receive if they liquidated, GROSS of trading fees).
 * This matches the portfolio surface in /api/me/portfolio. The
 * earlier `priceCents * shares` mark-to-market path was naive — it
 * ignored slippage, so a holder of 289k shares of a $0.47-priced
 * stock showed $136k of "wealth" they couldn't actually realize.
 * The curve-discounted value is the only honest one for an AMM, so
 * leaderboard ↔ portfolio now agree.
 *
 * 50k curve evals on a 10k-user / 5-holdings-each dataset is still
 * a few ms in Node — `cashForShares` is the same shape as
 * `priceCents` underneath, just with a curve integral instead of a
 * point eval, so the cost profile is identical.
 */
async function computeAllTimeTraders(limit: number, offset: number): Promise<TraderRow[]> {
  // Pull a candidate pool larger than `limit` so the price-aware
  // sort has room to reorder. Cash balance is a strong predictor of
  // net worth but not the whole story (a user with $1k cash + $50k
  // of held stock outranks one with $5k cash + nothing). 5x the
  // requested page or 200, whichever is bigger.
  const candidatePool = Math.max(200, limit * 5);
  const candidates = await prisma.user.findMany({
    where: { isBanned: false, isDeleted: false },
    orderBy: { cashBalance: 'desc' },
    take: candidatePool,
    select: {
      id: true,
      username: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
      ...USER_COSMETICS_SELECT,
    },
  });

  const valued = candidates.map((u) => {
    let total = u.cashBalance;
    for (const h of u.holdings) {
      // Curve sell-out value, not naive mark-to-market. Guard against
      // the edge case where `holding.shares > stock.sharesOut`
      // (shouldn't happen but cashForShares enforces the precondition
      // server-side, so a stale read would crash here without this).
      if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
        total += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
      }
    }
    return {
      id: u.id,
      username: u.username,
      netWorth: total,
      cosmetics: toUserCosmetics(u),
    };
  });

  valued.sort((a, b) => (b.netWorth > a.netWorth ? 1 : b.netWorth < a.netWorth ? -1 : 0));
  const page = valued.slice(offset, offset + limit);

  return page.map((v, i) => ({
    rank: offset + i + 1,
    userId: v.id,
    username: v.username,
    netWorthCents: v.netWorth.toString(),
    weekGainCents: null,
    ...v.cosmetics,
  }));
}

/**
 * Weekly traders = ranked by money gained this week. Money gained
 * = currentNetWorth - netWorthAtStartOfWeek.
 *
 * The start-of-week net worth comes from `UserNetWorthSnapshot`
 * keyed on (userId, weekStart). On first read of the week for a
 * user with no snapshot yet, we LAZILY take one with their current
 * net worth — their gain becomes 0 from this moment forward. A
 * future weekly-reset cron can pre-populate snapshots for all
 * users at Sunday 00:00 UTC for consistent baselines, but the lazy
 * fallback keeps the board working today without that.
 */
async function computeWeeklyTraders(limit: number, offset: number): Promise<TraderRow[]> {
  const since = weekStart();

  const candidatePool = Math.max(200, limit * 5);
  const candidates = await prisma.user.findMany({
    where: { isBanned: false, isDeleted: false },
    orderBy: { cashBalance: 'desc' },
    take: candidatePool,
    select: {
      id: true,
      username: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
      ...USER_COSMETICS_SELECT,
    },
  });
  if (candidates.length === 0) return [];

  // Compute current net worth for every candidate first — needed
  // both for the gain math AND for any lazy-snapshot inserts. Uses
  // the same `cashForShares` curve sell-out value as the portfolio
  // surface so weekly-gain rankings reflect liquidatable wealth, not
  // naive mark-to-market.
  const currentByUser = new Map<string, bigint>();
  for (const u of candidates) {
    let netWorth = u.cashBalance;
    for (const h of u.holdings) {
      if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
        netWorth += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
      }
    }
    currentByUser.set(u.id, netWorth);
  }

  // Bulk-load existing snapshots for this week.
  const snapshots = await prisma.userNetWorthSnapshot.findMany({
    where: { weekStart: since, userId: { in: candidates.map((c) => c.id) } },
    select: { userId: true, netWorthCents: true },
  });
  const snapshotByUser = new Map<string, bigint>(snapshots.map((s) => [s.userId, s.netWorthCents]));

  // Lazy snapshot: any candidate without a snapshot gets one
  // taken NOW with their current net worth. Their weekGain
  // becomes 0 from this moment forward — accurate at the read
  // boundary even if the cron didn't pre-populate.
  const missing = candidates.filter((c) => !snapshotByUser.has(c.id));
  if (missing.length > 0) {
    await prisma.userNetWorthSnapshot.createMany({
      data: missing.map((u) => ({
        userId: u.id,
        weekStart: since,
        netWorthCents: currentByUser.get(u.id) ?? 0n,
      })),
      skipDuplicates: true,
    });
    for (const u of missing) {
      snapshotByUser.set(u.id, currentByUser.get(u.id) ?? 0n);
    }
  }

  const valued = candidates.map((u) => {
    const current = currentByUser.get(u.id) ?? 0n;
    const baseline = snapshotByUser.get(u.id) ?? current;
    return {
      id: u.id,
      username: u.username,
      netWorth: current,
      weekGain: current - baseline,
      cosmetics: toUserCosmetics(u),
    };
  });

  valued.sort((a, b) => {
    // Money gained desc; net worth desc as a stable tie-break.
    if (a.weekGain !== b.weekGain) return b.weekGain > a.weekGain ? 1 : -1;
    return b.netWorth > a.netWorth ? 1 : b.netWorth < a.netWorth ? -1 : 0;
  });

  const page = valued.slice(offset, offset + limit);
  return page.map((v, i) => ({
    rank: offset + i + 1,
    userId: v.id,
    username: v.username,
    netWorthCents: v.netWorth.toString(),
    weekGainCents: v.weekGain.toString(),
    ...v.cosmetics,
  }));
}

/**
 * Curve-derived launch price in centi-cents — the price right
 * after the $500 creator buy-in lands. Deterministic constant
 * (every stock starts at the same curve point), so we compute it
 * once at module load. Used as the weekly leaderboard baseline
 * for stocks with no pre-weekStart PriceHistory; matches the
 * stock-detail page's "since launch" math exactly.
 */
function computeLaunchPriceCC(): bigint {
  const launchSharesOut = sharesForCash(0n, 0n, CREATOR_INITIAL_BUYIN_CENTS);
  return priceCentiCents(CREATOR_INITIAL_BUYIN_CENTS, launchSharesOut);
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 50;
  return Math.min(HARD_LIMIT, Math.floor(limit));
}

function clampOffset(offset: number): number {
  if (!Number.isFinite(offset) || offset < 0) return 0;
  return Math.floor(offset);
}

/**
 * Background fan-out: for each user in the top-10 we just computed,
 * record their `first_leaderboard_appearance` milestone if it isn't
 * already set. Idempotent (the engagement helper short-circuits when
 * the milestone exists), and never blocks the leaderboard read —
 * caller invokes via `void` so the response goes back immediately.
 */
async function fireFirstLeaderboardAppearance(
  rows: Array<{ userId: string; rank: number; kind: LeaderboardRankKind }>,
): Promise<void> {
  if (rows.length === 0) return;
  // Pre-fetch every candidate's milestone bag so we can both (a) skip
  // the engagement write for users who already have the milestone and
  // (b) fire the analytics event ONLY for the genuine first time.
  // Engagement is idempotent on its own — but `trackEvent` isn't, and
  // we don't want a leaderboard re-render on the same week to spam
  // PostHog with another `first_leaderboard_appearance` per user.
  const userIds = Array.from(new Set(rows.map((r) => r.userId)));
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, engagementMilestones: true },
  });
  const alreadyByUser = new Map<string, boolean>();
  for (const u of users) {
    const ms = (u.engagementMilestones ?? {}) as Record<string, string>;
    alreadyByUser.set(u.id, Boolean(ms.first_leaderboard_appearance));
  }
  await Promise.all(
    rows.map(async (r) => {
      if (alreadyByUser.get(r.userId)) return;
      await recordEngagement(r.userId, 'first_leaderboard_appearance');
      trackEvent({
        userId: r.userId,
        event: 'first_leaderboard_appearance',
        properties: {
          category: r.kind,
          rank: r.rank,
        },
      });
    }),
  );
}

type RankNotification = {
  recipientUserId: string;
  rank: number;
  kind: LeaderboardRankKind;
  periodLabel: string;
  stockId?: string;
  stockTicker?: string;
  preview: string;
};

/**
 * Background fan-out: for each (recipient, kind) in the top-10 we
 * just computed, insert a leaderboard-rank notification IF one
 * doesn't already exist for that (recipient, kind, week) bucket.
 * Notifies via the socket layer so the bell + toast update live.
 *
 * Each entry is wrapped in its own tiny transaction so a single
 * dedup-conflict on one entry doesn't roll back the rest. Errors
 * are swallowed (logged via console.warn) — leaderboard reads must
 * not be visible to users as failures just because a notification
 * insert raced.
 */
async function fireLeaderboardRankNotifications(entries: RankNotification[]): Promise<void> {
  if (entries.length === 0) return;
  await Promise.all(
    entries.map(async (e) => {
      try {
        const pending = await prisma.$transaction((tx) =>
          notifyLeaderboardRank(tx, {
            recipientUserId: e.recipientUserId,
            kind: e.kind,
            rank: e.rank,
            periodLabel: e.periodLabel,
            stockId: e.stockId,
            stockTicker: e.stockTicker,
            preview: e.preview,
          }),
        );
        for (const p of pending) broadcastNotificationNew(p.recipientUserId, p.notification);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.warn('[leaderboard-notify] insert failed', { kind: e.kind, err });
      }
    }),
  );
}

/**
 * Reset for tests — clears the in-memory cache between cases so a
 * stale 60s entry doesn't leak fixture data into a sibling test.
 * Public so tests can call it; production code should not.
 */
export function _clearLeaderboardCacheForTests(): void {
  CACHE.clear();
}

/**
 * Top clans. Two sort modes share one fetcher because both need the
 * same per-clan member roster + curve-priced holdings sum to render
 * the row body (member count + total net worth side-by-side in the
 * UI). The only thing that changes is the ORDER BY.
 *
 * Net worth is summed across every member's (cash + curve-priced
 * holdings) — global stocks AND clan-scoped stocks both contribute,
 * matching the explicit product decision that scoping is a
 * visibility/access boundary, not a separate ledger. Same
 * cashForShares walk as computeAllTimeTraders so the math stays
 * consistent across boards.
 *
 * Cache: 60s in-memory, same as the other live boards. Per-clan net
 * worth touches every member's holdings so this is the most
 * expensive board to compute; the TTL keeps the worst case bounded.
 */
export async function topClans(args: {
  sort: ClanLeaderboardSort;
  limit: number;
  offset: number;
}): Promise<ClanRow[]> {
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  const cacheKey = `clans:${args.sort}:${limit}:${offset}`;
  const cached = readCache<ClanRow[]>(cacheKey);
  if (cached) return cached;

  const clans = await prisma.clan.findMany({
    where: { disbandedAt: null },
    select: {
      id: true,
      slug: true,
      name: true,
      imageUrl: true,
      memberCount: true,
      members: { select: { userId: true } },
    },
  });
  if (clans.length === 0) return writeCache(cacheKey, [], LIVE_TTL_MS);

  const allUserIds = new Set<string>();
  for (const c of clans) for (const m of c.members) allUserIds.add(m.userId);

  const users = await prisma.user.findMany({
    where: { id: { in: [...allUserIds] }, isBanned: false, isDeleted: false },
    select: {
      id: true,
      cashBalance: true,
      holdings: {
        select: {
          shares: true,
          stock: { select: { cashIn: true, sharesOut: true } },
        },
      },
    },
  });

  const netWorthByUser = new Map<string, bigint>();
  for (const u of users) {
    let total = u.cashBalance;
    for (const h of u.holdings) {
      if (h.shares > 0n && h.stock.sharesOut >= h.shares) {
        total += cashForShares(h.stock.cashIn, h.stock.sharesOut, h.shares);
      }
    }
    netWorthByUser.set(u.id, total);
  }

  type Aggregated = {
    clanId: string;
    slug: string;
    name: string;
    imageUrl: string | null;
    memberCount: number;
    totalNetWorth: bigint;
  };

  const aggregated: Aggregated[] = clans.map((c) => {
    let total = 0n;
    for (const m of c.members) {
      total += netWorthByUser.get(m.userId) ?? 0n;
    }
    return {
      clanId: c.id,
      slug: c.slug,
      name: c.name,
      imageUrl: c.imageUrl,
      // Use the live count from the relation (authoritative) rather
      // than the denorm — denorm drift would silently corrupt the
      // ranking, and the relation is already loaded.
      memberCount: c.members.length,
      totalNetWorth: total,
    };
  });

  aggregated.sort((a, b) => {
    if (args.sort === 'members') {
      if (a.memberCount !== b.memberCount) return b.memberCount - a.memberCount;
      // Ties broken by total net worth desc, then by name asc for stability.
      if (a.totalNetWorth !== b.totalNetWorth) return b.totalNetWorth > a.totalNetWorth ? 1 : -1;
      return a.name.localeCompare(b.name);
    }
    if (a.totalNetWorth !== b.totalNetWorth) return b.totalNetWorth > a.totalNetWorth ? 1 : -1;
    if (a.memberCount !== b.memberCount) return b.memberCount - a.memberCount;
    return a.name.localeCompare(b.name);
  });

  const slice = aggregated.slice(offset, offset + limit);
  const rows: ClanRow[] = slice.map((c, i) => ({
    rank: offset + i + 1,
    clanId: c.clanId,
    slug: c.slug,
    name: c.name,
    imageUrl: c.imageUrl,
    memberCount: c.memberCount,
    totalNetWorthCents: c.totalNetWorth.toString(),
  }));
  return writeCache(cacheKey, rows, LIVE_TTL_MS);
}
