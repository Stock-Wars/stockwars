import { CREATOR_INITIAL_BUYIN_CENTS, priceCentiCents, sharesForCash } from '@stockwars/config';
import type { PrestigeTier, Stock } from '@stockwars/db';
import { prisma } from '../lib/prisma.js';
import { daysAgo } from '../lib/time-buckets.js';
import {
  TOMBSTONE_COSMETICS,
  USER_COSMETICS_SELECT,
  toUserCosmetics,
} from '../lib/user-cosmetics.js';
import { hiddenUserIds } from './blocks.js';

/**
 * Canonical "launch price" for any stock — the curve point right after
 * the creator's $500 buy-in. Used as the fallback baseline for
 * `change24hBps` when a stock is too young for a 24h-old PriceHistory
 * row. Without this fallback, brand-new stocks always render as
 * "+0.0%" no matter how much they've actually moved, which trips up
 * users who just bought in and expect to see the green tick.
 */
const LAUNCH_PRICE_CENTI_CENTS = (() => {
  const launchSharesOut = sharesForCash(0n, 0n, CREATOR_INITIAL_BUYIN_CENTS);
  return priceCentiCents(CREATOR_INITIAL_BUYIN_CENTS, launchSharesOut);
})();

/**
 * Phase 4 — discovery feed + trending set.
 *
 * Four filters:
 *   - `trending`         24h cashflow (StockTradeWindow), >=5 trades.
 *                        Falls back to "any stock with any 24h volume",
 *                        then to "newest stocks", so the chip always
 *                        renders something on a small game.
 *   - `top_gainers_24h`  current price vs 24h-old baseline, >=5 trades.
 *                        Same fallback chain.
 *   - `newly_listed`     newest stocks by createdAt desc. Originally
 *                        spec'd as "graduated (cashIn >= $1M)" but
 *                        relaxed because no stocks meet that bar on
 *                        a fresh game; the graduated semantic moves
 *                        to the `listed` filter below.
 *   - `listed`           graduated stocks (cashIn >= LISTING_THRESHOLD).
 *                        Replaces the original `friends_trading` —
 *                        more useful surface than an implicit-friends
 *                        graph that's empty for most viewers.
 *
 * The `isTrending` flag on every result is membership of a separate
 * cached Set<stockId> — top 5% of stocks by 24h cashflow with the
 * same >=5 trade noise floor. Computed once per cache window so the
 * per-stock check is O(1) at render time.
 *
 * In-memory cache, 60s TTL — same pattern as leaderboards.
 */

export type DiscoveryFilter =
  | 'trending'
  | 'top_gainers_24h'
  | 'top_losers_24h'
  | 'most_expensive'
  | 'newly_listed'
  | 'listed';

export type DiscoveryItem = {
  stockId: string;
  ticker: string;
  displayName: string;
  creatorUsername: string;
  currentPriceCentiCents: string;
  /** Basis points: -1234 = -12.34%, +500 = +5%. */
  change24hBps: number;
  volume24hCents: string;
  holders: number;
  /** Phase 4 follow-up: total likes + unique viewers, denormalized. */
  likeCount: number;
  viewerCount: number;
  /** Phase 4 follow-up: viewer's own like state on this stock. */
  viewerLiked: boolean;
  isTrending: boolean;
  listedAt: string | null;
  // Phase 7: VIP creator persistence + custom branding. Surfaced on
  // every discovery card so the lime checkmark + custom tile show up
  // wherever the user browses.
  isVerified: boolean;
  customColorPrimary: string | null;
  customColorAccent: string | null;
  customGlyphId: string | null;
  customImageUrl: string | null;
  // Phase 7 follow-on: creator cosmetics + prestige tiers. Drives the
  // styled username + equipped-badge next to "@creatorname" on every
  // discovery card. Same shape as every other cross-user DTO.
  creatorVipUsernameColor: string | null;
  creatorVipUsernameGlow: boolean;
  creatorVipBadgeIds: string[];
  creatorPrestigeBadges: PrestigeTier[];
  creatorEquippedBadge: PrestigeTier | null;
  creatorEffectiveBadge: PrestigeTier | null;
};

export type DiscoveryResponse = {
  items: DiscoveryItem[];
  nextCursor: string | null;
};

const FEED_TTL_MS = 60_000;
const TRENDING_TTL_MS = 60_000;
const MIN_TRADES_FOR_TRENDING = 5;
const TRENDING_TOP_PCT = 0.05;
const HARD_LIMIT = 50;

type CacheEntry<T> = { result: T; expires: number };
const FEED_CACHE = new Map<string, CacheEntry<DiscoveryResponse>>();

let trendingSet: { ids: Set<string>; expires: number } | null = null;

function cacheGet<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const e = map.get(key);
  if (!e) return null;
  if (e.expires <= Date.now()) {
    map.delete(key);
    return null;
  }
  return e.result;
}

function cachePut<T>(map: Map<string, CacheEntry<T>>, key: string, result: T, ttlMs: number): T {
  map.set(key, { result, expires: Date.now() + ttlMs });
  return result;
}

/**
 * Top 5% by 24h cashflow with at least MIN_TRADES_FOR_TRENDING
 * trades in the window. The set is the source of truth for the
 * `isTrending` flag everywhere — discovery feed, stock detail
 * payload, etc.
 */
export async function getTrendingStockIds(): Promise<Set<string>> {
  const now = Date.now();
  if (trendingSet && trendingSet.expires > now) return trendingSet.ids;

  const since = daysAgo(1);
  const grouped = await prisma.stockTradeWindow.groupBy({
    by: ['stockId'],
    where: { hourBucket: { gte: since } },
    _sum: { cashFlowCents: true, tradeCount: true },
    orderBy: { _sum: { cashFlowCents: 'desc' } },
  });

  const eligible = grouped.filter((g) => (g._sum.tradeCount ?? 0) >= MIN_TRADES_FOR_TRENDING);
  // Top 5% — round up so a small set (say 4 stocks) still picks at
  // least one. 0 stocks → empty set.
  const cutoff = Math.max(1, Math.ceil(eligible.length * TRENDING_TOP_PCT));
  const ids = new Set(eligible.slice(0, cutoff).map((g) => g.stockId));

  trendingSet = { ids, expires: now + TRENDING_TTL_MS };
  return ids;
}

/** Convenience for the stock detail handler (single-stock check). */
export async function isStockTrending(stockId: string): Promise<boolean> {
  const set = await getTrendingStockIds();
  return set.has(stockId);
}

/**
 * Drop every cached discovery feed page + the trending set. Called
 * from the trade flow after a buy or sell commits so the markets
 * list reflects the new price within milliseconds instead of waiting
 * out the 60s TTL — the bug surfaced as "markets shows $0.15 but the
 * detail page shows $0.22".
 *
 * Coarse on purpose: the cache key includes filter + cursor + limit
 * (any of which could include the just-traded stock under any
 * filter), and clearing the whole map is O(N) over a tiny entry
 * count. Per-stock invalidation would mean replicating the cache
 * key inversion logic and isn't worth the complexity at this scale.
 */
export function invalidateDiscoveryCache(): void {
  FEED_CACHE.clear();
  trendingSet = null;
}

export async function discoveryFeed(args: {
  filter: DiscoveryFilter;
  limit: number;
  cursor: string | null;
  /**
   * Free-text search. When set (and non-empty after trim), the
   * search overrides the filter: results are stocks whose ticker
   * OR displayName contains the query (case-insensitive). The
   * filter chip becomes a no-op while the user types — search
   * always wins because they're being explicit.
   */
  q?: string | null;
  /**
   * Viewer userId — used to populate per-row `viewerLiked` so the
   * heart button renders in its correct filled/outline state on
   * first paint. Critically the viewer is NOT part of the cache
   * key: the cached payload carries `viewerLiked: false` for every
   * row and we layer the per-viewer like state on AFTER the cache
   * hit. This way a like flip is reflected on the next page load
   * (no 60s lag), and the cache slot is shared across viewers.
   *
   * Pass `null` for unauthenticated callers (e.g. the public
   * landing-page "Top stocks right now" rail) — the response then
   * carries `viewerLiked: false` everywhere, and like-flip latency
   * doesn't apply because the viewer can't like anything yet.
   */
  viewerUserId: string | null;
}): Promise<DiscoveryResponse> {
  const limit = clampLimit(args.limit);
  const trending = await getTrendingStockIds();

  const trimmedQ = args.q?.trim() ?? '';
  if (trimmedQ.length > 0) {
    // Search results aren't cached per-query — the cache key space
    // is unbounded by user input and the search query is already a
    // single indexed Prisma call. Cheaper to skip the cache than
    // to risk it growing unbounded.
    const base = await runSearch(trimmedQ, limit, args.cursor, trending);
    return applyViewerLikes(base, args.viewerUserId);
  }

  const cacheKey = `${args.filter}:${args.cursor ?? ''}:${limit}`;
  let base = cacheGet(FEED_CACHE, cacheKey);
  if (!base) {
    switch (args.filter) {
      case 'trending':
        base = await runTrending(limit, args.cursor, trending);
        break;
      case 'top_gainers_24h':
        base = await runTopGainers24h(limit, args.cursor, trending, 'gainers');
        break;
      case 'top_losers_24h':
        base = await runTopGainers24h(limit, args.cursor, trending, 'losers');
        break;
      case 'most_expensive':
        base = await runMostExpensive(limit, args.cursor, trending);
        break;
      case 'newly_listed':
        base = await runNewest(limit, args.cursor, trending);
        break;
      case 'listed':
        base = await runListed(limit, args.cursor, trending);
        break;
    }
    cachePut(FEED_CACHE, cacheKey, base, FEED_TTL_MS);
  }

  return applyViewerLikes(base, args.viewerUserId);
}

/**
 * Layer fresh per-viewer + per-stock state onto a cached response:
 *   - `viewerLiked` from the viewer's StockLike rows
 *   - `likeCount` + `viewerCount` from the live Stock row
 *
 * The cached payload's `likeCount`/`viewerCount` are denormalized
 * snapshots from when the cache was populated — stale within the
 * 60s window. A like-then-unlike inside that window would otherwise
 * show the post-like count on refresh until the cache expired
 * (the bug users hit). Re-reading the live counts is one bulk
 * findMany — cheap, and keeps the heavy ranking work cached.
 */
async function applyViewerLikes(
  base: DiscoveryResponse,
  viewerUserId: string | null,
): Promise<DiscoveryResponse> {
  if (base.items.length === 0) return base;
  const stockIds = base.items.map((i) => i.stockId);
  // Anonymous callers don't need the StockLike read — they can't have
  // liked anything yet. Save the round-trip; still refresh the live
  // like/view counts so the public landing page sees fresh numbers.
  const [liked, freshStocks, hidden] = await Promise.all([
    viewerUserId
      ? prisma.stockLike.findMany({
          where: { userId: viewerUserId, stockId: { in: stockIds } },
          select: { stockId: true },
        })
      : Promise.resolve([] as Array<{ stockId: string }>),
    prisma.stock.findMany({
      where: { id: { in: stockIds } },
      select: { id: true, likeCount: true, viewerCount: true, creatorId: true },
    }),
    // Block enforcement — filter out any item whose creator either
    // blocked the viewer or has been blocked by the viewer. Cheap
    // single-query read; the cache is per-filter not per-viewer, so
    // we apply the per-viewer scrub on the way out the door.
    viewerUserId ? hiddenUserIds(viewerUserId) : Promise.resolve(new Set<string>()),
  ]);
  const likedSet = new Set(liked.map((l) => l.stockId));
  const freshById = new Map(freshStocks.map((s) => [s.id, s]));
  const filtered = base.items.filter((it) => {
    const meta = freshById.get(it.stockId);
    if (!meta) return true; // stock vanished from DB; let the existing item through
    return !hidden.has(meta.creatorId);
  });
  return {
    ...base,
    items: filtered.map((it) => {
      const fresh = freshById.get(it.stockId);
      return {
        ...it,
        viewerLiked: likedSet.has(it.stockId),
        likeCount: fresh?.likeCount ?? it.likeCount,
        viewerCount: fresh?.viewerCount ?? it.viewerCount,
      };
    }),
  };
}

/**
 * Free-text stock search. Matches `ticker` OR `displayName`
 * case-insensitively. Pagination uses the same encoded-index
 * cursor as trending/top_gainers (the result set is small enough
 * to slice in-memory without DB-side cursor support).
 */
async function runSearch(
  q: string,
  limit: number,
  cursor: string | null,
  trending: Set<string>,
): Promise<DiscoveryResponse> {
  const stocks = await prisma.stock.findMany({
    where: {
      status: { in: ['ACTIVE', 'LISTED'] },
      // Clan-scoped stocks never surface in global search.
      clanId: null,
      OR: [
        { ticker: { contains: q, mode: 'insensitive' } },
        { displayName: { contains: q, mode: 'insensitive' } },
      ],
    },
    orderBy: [{ holderCount: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });
  if (stocks.length === 0) return { items: [], nextCursor: null };
  const orderedIds = stocks.map((s) => s.id);
  const ordered = paginateIds(orderedIds, cursor, limit);
  const items = await hydrateItems(ordered.ids, trending);
  return { items, nextCursor: ordered.nextCursor };
}

// Trending composite-score weights. Tuned to reflect intent:
//   - Holders: most stable, most expensive signal (real money committed).
//   - Likes: intentional public endorsement.
//   - Trades 24h (count): activity events in the window.
//   - Trade SIZE 24h ($/100): the dollars actually moving — a few
//     whale trades count as much as many small trades. Divided by
//     100 (cents → dollars) so the magnitudes line up roughly with
//     the count-based signals; otherwise a single $1k trade would
//     dominate hundreds of holders.
//   - Comments 24h: explicit engagement (text written).
//   - Views: lightweight curiosity signal — one click = one count.
//   - Reactions 24h: cheapest engagement; weighted lowest.
// Numbers are relative ranking weights, not displayed values.
const TRENDING_WEIGHT_HOLDERS = 10;
const TRENDING_WEIGHT_LIKES = 4;
const TRENDING_WEIGHT_TRADES_24H = 5;
const TRENDING_WEIGHT_TRADE_DOLLARS_24H = 1; // applied per dollar
const TRENDING_WEIGHT_COMMENTS_24H = 3;
const TRENDING_WEIGHT_VIEWS = 1;
const TRENDING_WEIGHT_REACTIONS_24H = 1;

/**
 * Trending — composite ranking that combines four signals:
 *   - holderCount   (organic interest, most stable signal)
 *   - trades 24h    (real activity)
 *   - comments 24h  (engagement)
 *   - reactions 24h (lighter engagement)
 *
 * Score = Σ (signal × weight). Tie-broken by createdAt desc.
 * Every active/listed stock appears so the chip is never empty.
 *
 * The strict 5-trade noise floor still gates the `isTrending`
 * boost-pill flag (computed by getTrendingStockIds) — that signal
 * stays meaningful for the per-stock badge even though the
 * trending list itself doesn't filter on it.
 */
async function runTrending(
  limit: number,
  cursor: string | null,
  trending: Set<string>,
): Promise<DiscoveryResponse> {
  const allStocks = await prisma.stock.findMany({
    where: { status: { in: ['ACTIVE', 'LISTED'] }, clanId: null },
    select: {
      id: true,
      holderCount: true,
      likeCount: true,
      viewerCount: true,
      createdAt: true,
    },
  });
  if (allStocks.length === 0) return { items: [], nextCursor: null };

  const stockIds = allStocks.map((s) => s.id);
  const since = daysAgo(1);

  // Batched queries cover the time-windowed signals. Likes +
  // holders + views come from the Stock row itself (denormalized
  // counters, kept in sync at write time so reads are free).
  // Trade.totalCents both COUNTS the trades AND sums the dollars
  // moved, so a few whale trades pull weight on top of a long
  // tail of small ones. Reactions are joined through Comment so
  // we filter by the reaction's own createdAt AND the comment's
  // stockId; one row per reaction is fine at this scale (24h of
  // reactions is bounded).
  const [tradeAgg, commentCounts, reactionRows] = await Promise.all([
    prisma.trade.groupBy({
      by: ['stockId'],
      where: { stockId: { in: stockIds }, createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    prisma.comment.groupBy({
      by: ['stockId'],
      where: {
        stockId: { in: stockIds },
        createdAt: { gte: since },
        deletedAt: null,
      },
      _count: { _all: true },
    }),
    prisma.commentReaction.findMany({
      where: {
        createdAt: { gte: since },
        comment: { stockId: { in: stockIds } },
      },
      select: { comment: { select: { stockId: true } } },
    }),
  ]);

  const tradeCountByStock = new Map(tradeAgg.map((t) => [t.stockId, t._count._all]));
  const tradeDollarsByStock = new Map(
    tradeAgg.map((t) => [t.stockId, Number((t._sum.totalCents ?? 0n) / 100n)] as const),
  );
  const commentByStock = new Map(commentCounts.map((c) => [c.stockId, c._count._all]));
  const reactionByStock = new Map<string, number>();
  for (const r of reactionRows) {
    if (!r.comment) continue;
    const sid = r.comment.stockId;
    reactionByStock.set(sid, (reactionByStock.get(sid) ?? 0) + 1);
  }

  const scored = allStocks.map((s) => ({
    stock: s,
    score:
      s.holderCount * TRENDING_WEIGHT_HOLDERS +
      s.likeCount * TRENDING_WEIGHT_LIKES +
      s.viewerCount * TRENDING_WEIGHT_VIEWS +
      (tradeCountByStock.get(s.id) ?? 0) * TRENDING_WEIGHT_TRADES_24H +
      (tradeDollarsByStock.get(s.id) ?? 0) * TRENDING_WEIGHT_TRADE_DOLLARS_24H +
      (commentByStock.get(s.id) ?? 0) * TRENDING_WEIGHT_COMMENTS_24H +
      (reactionByStock.get(s.id) ?? 0) * TRENDING_WEIGHT_REACTIONS_24H,
  }));

  scored.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    return b.stock.createdAt.getTime() - a.stock.createdAt.getTime();
  });

  const orderedIds = scored.map((s) => s.stock.id);
  const ordered = paginateIds(orderedIds, cursor, limit);
  const items = await hydrateItems(ordered.ids, trending);
  return { items, nextCursor: ordered.nextCursor };
}

/**
 * Top gainers — every active/listed stock ranked by price change,
 * tie-broken by createdAt. Uses 24h baseline when available,
 * otherwise since-launch %, otherwise zero. Stocks with no
 * baseline still show up but sort to the bottom — same "never
 * empty" guarantee as trending.
 */
async function runTopGainers24h(
  limit: number,
  cursor: string | null,
  trending: Set<string>,
  direction: 'gainers' | 'losers' = 'gainers',
): Promise<DiscoveryResponse> {
  const allStocks = await prisma.stock.findMany({
    where: { status: { in: ['ACTIVE', 'LISTED'] }, clanId: null },
  });
  if (allStocks.length === 0) return { items: [], nextCursor: null };

  const since = daysAgo(1);
  const ranked = await rankByChangeBps(
    allStocks.map((s) => s.id),
    since,
  );
  // gainers = sorted desc by bps (rankByChangeBps returns desc).
  // losers = same set, sort flipped — biggest drops lead.
  const ordered2 = direction === 'losers' ? [...ranked].reverse() : ranked;
  const orderedIds = ordered2.map((r) => r.stock.id);
  const ordered = paginateIds(orderedIds, cursor, limit);
  const items = await hydrateItems(ordered.ids, trending);
  return { items, nextCursor: ordered.nextCursor };
}

/**
 * "Most Expensive" — every active/listed stock ranked by current
 * spot price (centi-cent precision). Pure price ranking, no
 * windowing. Mirrors the leaderboard's Most Expensive tab.
 */
async function runMostExpensive(
  limit: number,
  cursor: string | null,
  trending: Set<string>,
): Promise<DiscoveryResponse> {
  const allStocks = await prisma.stock.findMany({
    where: { status: { in: ['ACTIVE', 'LISTED'] }, clanId: null },
  });
  if (allStocks.length === 0) return { items: [], nextCursor: null };

  // Price is fully determined by cashIn — sort on that descending
  // for a deterministic ranking that matches priceCentiCents().
  const sorted = [...allStocks].sort((a, b) => {
    if (a.cashIn !== b.cashIn) return b.cashIn > a.cashIn ? 1 : -1;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
  const orderedIds = sorted.map((s) => s.id);
  const ordered = paginateIds(orderedIds, cursor, limit);
  const items = await hydrateItems(ordered.ids, trending);
  return { items, nextCursor: ordered.nextCursor };
}

/**
 * "New" — newest stocks by createdAt desc. Relaxed from the spec's
 * "cashIn >= $1M" because no stocks meet that bar on a small game,
 * and a permanently-empty chip is a worse UX than a slightly looser
 * semantic. The graduated semantic moves to the `listed` filter.
 */
async function runNewest(
  limit: number,
  cursor: string | null,
  trending: Set<string>,
): Promise<DiscoveryResponse> {
  const cursorAt = cursor ? new Date(cursor) : null;
  const stocks = await prisma.stock.findMany({
    where: {
      status: { in: ['ACTIVE', 'LISTED'] },
      clanId: null,
      ...(cursorAt ? { createdAt: { lt: cursorAt } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
  });
  const hasMore = stocks.length > limit;
  const page = hasMore ? stocks.slice(0, limit) : stocks;
  const nextCursor = hasMore ? (page[page.length - 1]?.createdAt.toISOString() ?? null) : null;
  const items = await hydrateItems(
    page.map((s) => s.id),
    trending,
  );
  return { items, nextCursor };
}

/**
 * "Listed" — every stock that has ever crossed the listing
 * threshold. Sorted by listedAt desc so the most recent graduations
 * lead. Listing is STICKY: once a stock graduates we stamp
 * `listedAt` permanently, even if subsequent sells drop `cashIn`
 * back below the threshold. Earlier this query also gated on
 * `cashIn >= LISTING_THRESHOLD_CENTS`, which silently hid any
 * listed stock whose price had since dipped (Bitcoin was the bug
 * report). `listedAt: not null` is the right and only check.
 */
async function runListed(
  limit: number,
  cursor: string | null,
  trending: Set<string>,
): Promise<DiscoveryResponse> {
  const cursorAt = cursor ? new Date(cursor) : null;
  const stocks = await prisma.stock.findMany({
    where: {
      clanId: null,
      listedAt: cursorAt ? { not: null, lt: cursorAt } : { not: null },
      // Phase 6 follow-up: force-deleted stocks have status REMOVED
      // (filtered out by other discovery feeds via the status check)
      // but the `listed` feed keys off `listedAt`, so add an explicit
      // forceDeletedAt filter here too.
      forceDeletedAt: null,
    },
    orderBy: { listedAt: 'desc' },
    take: limit + 1,
  });
  const hasMore = stocks.length > limit;
  const page = hasMore ? stocks.slice(0, limit) : stocks;
  const nextCursor =
    hasMore && page[page.length - 1]?.listedAt
      ? (page[page.length - 1]?.listedAt?.toISOString() ?? null)
      : null;
  const items = await hydrateItems(
    page.map((s) => s.id),
    trending,
  );
  return { items, nextCursor };
}

/**
 * Compute (stock, 24h-bps-change) pairs for the given ids and sort
 * by change descending. Stocks with no 24h baseline get `bps = 0`
 * and sink to the bottom rather than being excluded — keeps fallback
 * paths from going empty.
 */
async function rankByChangeBps(
  stockIds: string[],
  since: Date,
): Promise<Array<{ stock: Stock; bps: number }>> {
  if (stockIds.length === 0) return [];
  const stocks = await prisma.stock.findMany({ where: { id: { in: stockIds } } });
  const baselines = await Promise.all(
    stocks.map(async (s) => {
      const baseline = await prisma.priceHistory.findFirst({
        where: { stockId: s.id, timestamp: { lte: since } },
        orderBy: { timestamp: 'desc' },
        select: { priceCents: true },
      });
      const currentCC = priceCentiCents(s.cashIn, s.sharesOut);
      if (!baseline || baseline.priceCents <= 0n) {
        return { stock: s, bps: 0 };
      }
      const baselineCC = baseline.priceCents * 100n;
      const bps = Number(((currentCC - baselineCC) * 10_000n) / baselineCC);
      return { stock: s, bps };
    }),
  );
  return baselines.sort((a, b) => b.bps - a.bps);
}

/**
 * Cursor-paginate a precomputed ordered array of stock ids. Cursor
 * is the index, base64-encoded for opacity. Used by `trending` and
 * `top_gainers_24h` where the ordering comes from an in-memory
 * sort, not a DB-side index.
 */
function paginateIds(
  ids: string[],
  cursor: string | null,
  limit: number,
): { ids: string[]; nextCursor: string | null } {
  const start = cursor ? Math.max(0, Number.parseInt(decodeCursor(cursor), 10)) : 0;
  if (Number.isNaN(start)) return { ids: ids.slice(0, limit), nextCursor: null };
  const slice = ids.slice(start, start + limit);
  const nextStart = start + slice.length;
  const nextCursor = nextStart < ids.length ? encodeCursor(String(nextStart)) : null;
  return { ids: slice, nextCursor };
}

function encodeCursor(s: string): string {
  return Buffer.from(s).toString('base64url');
}
function decodeCursor(s: string): string {
  return Buffer.from(s, 'base64url').toString('utf8');
}

/**
 * Hydrate ordered stockIds → DiscoveryItem[]. Pulls Stock,
 * creator username, 24h volume, holder count in batched queries
 * (no N+1) and preserves the input order.
 */
async function hydrateItems(
  orderedIds: string[],
  trending: Set<string>,
  eligibleIds?: Set<string>,
): Promise<DiscoveryItem[]> {
  if (orderedIds.length === 0) return [];
  const since = daysAgo(1);
  const [stocks, volumeAgg] = await Promise.all([
    prisma.stock.findMany({
      where: { id: { in: orderedIds } },
      include: {
        creator: {
          select: { username: true, isDeleted: true, ...USER_COSMETICS_SELECT },
        },
      },
    }),
    prisma.stockTradeWindow.groupBy({
      by: ['stockId'],
      where: { stockId: { in: orderedIds }, hourBucket: { gte: since } },
      _sum: { cashFlowCents: true },
    }),
  ]);
  const stockById = new Map(stocks.map((s) => [s.id, s]));
  const volumeByStock = new Map(
    volumeAgg.map((v) => [v.stockId, v._sum.cashFlowCents ?? 0n] as const),
  );

  // 24h price change requires a baseline. Two-stage lookup:
  //   1. Latest PriceHistory row from at least 24h ago (the canonical
  //      24h delta).
  //   2. If the stock is too young for #1 to return anything, fall
  //      back to the launch-price anchor (`LAUNCH_PRICE_CENTI_CENTS`)
  //      so a brand-new stock still renders a meaningful percentage
  //      after its first trade. Without this fallback the rail
  //      reads "+0.0%" forever for any stock under 24h old, which
  //      contradicts the actual price the user just moved.
  const change24hByStock = new Map<string, number>();
  await Promise.all(
    orderedIds.map(async (id) => {
      const s = stockById.get(id);
      if (!s) return;
      const currentCC = priceCentiCents(s.cashIn, s.sharesOut);
      const baseline = await prisma.priceHistory.findFirst({
        where: { stockId: id, timestamp: { lte: since } },
        orderBy: { timestamp: 'desc' },
        select: { priceCents: true },
      });
      if (baseline && baseline.priceCents > 0n) {
        const baselineCC = baseline.priceCents * 100n;
        const bps = Number(((currentCC - baselineCC) * 10_000n) / baselineCC);
        change24hByStock.set(id, bps);
        return;
      }
      if (LAUNCH_PRICE_CENTI_CENTS > 0n) {
        const bps = Number(
          ((currentCC - LAUNCH_PRICE_CENTI_CENTS) * 10_000n) / LAUNCH_PRICE_CENTI_CENTS,
        );
        change24hByStock.set(id, bps);
        return;
      }
      change24hByStock.set(id, 0);
    }),
  );

  const out: DiscoveryItem[] = [];
  for (const id of orderedIds) {
    const s = stockById.get(id);
    if (!s) continue;
    out.push({
      stockId: s.id,
      ticker: s.ticker,
      displayName: s.displayName,
      creatorUsername: s.creator.isDeleted ? 'deleted' : s.creator.username,
      currentPriceCentiCents: priceCentiCents(s.cashIn, s.sharesOut).toString(),
      change24hBps: change24hByStock.get(id) ?? 0,
      volume24hCents: (volumeByStock.get(id) ?? 0n).toString(),
      holders: s.holderCount,
      likeCount: s.likeCount,
      viewerCount: s.viewerCount,
      // Placeholder — `viewerLiked` is the only viewer-specific
      // field; it gets layered on after the cache hit by
      // `applyViewerLikes` so cached payloads stay shareable
      // across viewers.
      viewerLiked: false,
      // Trending boost requires BOTH membership in the cached
      // top-5% set AND eligibility (when the caller asserted one).
      isTrending: trending.has(s.id) && (eligibleIds === undefined || eligibleIds.has(s.id)),
      listedAt: s.listedAt ? s.listedAt.toISOString() : null,
      isVerified: s.isVerified,
      customColorPrimary: s.customColorPrimary,
      customColorAccent: s.customColorAccent,
      customGlyphId: s.customGlyphId,
      customImageUrl: s.customImageUrl,
      ...prefixedCreatorCosmetics(s.creator),
    });
  }
  return out;
}

type DiscoveryCreator = {
  isDeleted: boolean;
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  profileImageUrl: string | null;
  equippedBadge: PrestigeTier | null;
  badges: Array<{ tier: PrestigeTier }>;
};

/**
 * DiscoveryItem keeps creator cosmetics on the FLAT row (not a
 * nested `creator` object) so existing consumers don't need to
 * change shape. Prefix every cosmetic field with `creator` so the
 * shape doesn't collide with stock-level cosmetics like
 * `customColorPrimary` (which describes the stock tile, not the
 * creator's username).
 */
function prefixedCreatorCosmetics(creator: DiscoveryCreator) {
  const cosmetics = creator.isDeleted ? TOMBSTONE_COSMETICS : toUserCosmetics(creator);
  return {
    creatorVipUsernameColor: cosmetics.vipUsernameColor,
    creatorVipUsernameGlow: cosmetics.vipUsernameGlow,
    creatorVipBadgeIds: cosmetics.vipBadgeIds,
    creatorProfileImageUrl: cosmetics.profileImageUrl,
    creatorPrestigeBadges: cosmetics.prestigeBadges,
    creatorEquippedBadge: cosmetics.equippedBadge,
    creatorEffectiveBadge: cosmetics.effectiveBadge,
  };
}

function clampLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 20;
  return Math.min(HARD_LIMIT, Math.floor(limit));
}

/** Test-only cache reset. */
/**
 * Public helper: hydrate a specific set of stock IDs into the same
 * DiscoveryItem shape the global discovery feed returns, including
 * the viewer-specific `viewerLiked` flag. Used by surfaces that need
 * rich stock cards over a known subset (clan stock list, future:
 * portfolio holdings rail) without duplicating the price/volume/24h
 * delta math here in 4 different services.
 *
 * Caller controls the ID set + ordering. Returns items in the same
 * order as `stockIds`; missing rows are silently dropped (force-
 * deleted stocks fall through this way without throwing).
 */
export async function discoveryItemsForStockIds(args: {
  stockIds: string[];
  viewerUserId: string | null;
}): Promise<DiscoveryItem[]> {
  if (args.stockIds.length === 0) return [];
  const trending = await getTrendingStockIds();
  const items = await hydrateItems(args.stockIds, trending);
  const enriched = await applyViewerLikes({ items, nextCursor: null }, args.viewerUserId);
  return enriched.items;
}

export function _clearDiscoveryCacheForTests(): void {
  FEED_CACHE.clear();
  trendingSet = null;
}
