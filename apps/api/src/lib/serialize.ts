import { listingProgressPct, marketCapCents, priceCentiCents, priceCents } from '@stockwars/config';
import type { Holding, Stock, Trade, User } from '@stockwars/db';
import type { MeUser } from '@stockwars/types';

/**
 * Strip clerkId and other internal fields before returning a user to the client.
 * BigInt cents are serialized as numeric strings so JSON survives them.
 */
export function toMeUser(user: User): MeUser & { cashBalance: string } {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    cashBalance: user.cashBalance.toString() as unknown as MeUser['cashBalance'],
    isAdmin: user.isAdmin,
    hasPurchasedStarterPack: user.hasPurchasedStarterPack,
    referralCode: user.referralCode,
    referralCount: user.referralCount,
    lastDailyClaimAt: user.lastDailyClaimAt,
    streakDays: user.streakDays,
    createdAt: user.createdAt,
    accountClaimedAt: user.accountClaimedAt,
    cosmeticUnlockedAt: user.cosmeticUnlockedAt,
  } as MeUser & { cashBalance: string };
}

export type StockDTO = {
  id: string;
  ticker: string;
  displayName: string;
  description: string | null;
  creatorId: string;
  cashIn: string;
  sharesOut: string;
  /** Integer cents — kept for any consumer that needs whole-cent math. */
  priceCents: string;
  /** Centi-cents (1 unit = $0.0001). Use this for display via formatPrice. */
  priceCentiCents: string;
  marketCapCents: string;
  /**
   * cashIn high-water mark over the stock's lifetime. Clients derive ATH price
   * via `priceCentiCents(maxCashInCents, sharesOut)` if they need it —
   * `athPriceCentiCents` below is the precomputed convenience.
   */
  maxCashInCents: string;
  /** ATH price derived from maxCashInCents at full sub-cent precision. */
  athPriceCentiCents: string;
  volume24hCents: string;
  holderCount: number;
  /** Phase 4 follow-up: total likes + unique viewers, denormalized. */
  likeCount: number;
  viewerCount: number;
  status: Stock['status'];
  listingProgressPct: number;
  createdAt: string;
  lastTradedAt: string;
  listedAt: string | null;
};

export function toStockDTO(stock: Stock): StockDTO {
  return {
    id: stock.id,
    ticker: stock.ticker,
    displayName: stock.displayName,
    description: stock.description,
    creatorId: stock.creatorId,
    cashIn: stock.cashIn.toString(),
    sharesOut: stock.sharesOut.toString(),
    priceCents: priceCents(stock.cashIn, stock.sharesOut).toString(),
    priceCentiCents: priceCentiCents(stock.cashIn, stock.sharesOut).toString(),
    marketCapCents: marketCapCents(stock.cashIn, stock.sharesOut).toString(),
    maxCashInCents: stock.maxCashInCents.toString(),
    // ATH price derives from the cashIn high-water mark — uses 0n sharesOut
    // for the helper signature; the formula depends only on x. Sub-cent
    // precise so the display via formatPrice doesn't get stuck rounding to
    // a penny on an early-curve stock.
    athPriceCentiCents: priceCentiCents(stock.maxCashInCents, 0n).toString(),
    volume24hCents: stock.volume24hCents.toString(),
    holderCount: stock.holderCount,
    likeCount: stock.likeCount,
    viewerCount: stock.viewerCount,
    status: stock.status,
    listingProgressPct: listingProgressPct(stock.cashIn),
    createdAt: stock.createdAt.toISOString(),
    lastTradedAt: stock.lastTradedAt.toISOString(),
    listedAt: stock.listedAt ? stock.listedAt.toISOString() : null,
  };
}

export type HoldingDTO = {
  id: string;
  userId: string;
  stockId: string;
  shares: string;
  /**
   * Cumulative cash spent on currently-held shares (excludes fees). Avg cost
   * is computed at display time via `avgCostCentiCents()` below — never
   * stored as a derived per-share price. See trades.ts for the proportional
   * scaling on partial sells that keeps avg cost stable.
   */
  totalCashSpentCents: string;
  /** Avg cost in centi-cents (1 unit = $0.0001) — feed straight to formatPrice. */
  avgCostCentiCents: string;
  createdAt: string;
  updatedAt: string;
};

export function toHoldingDTO(holding: Holding): HoldingDTO {
  // avgCost = totalCashSpentCents / shares, expressed in centi-cents.
  // Multiply by 100 first so the integer division floors at sub-penny
  // precision instead of penny precision. shares can never be 0 on a
  // persisted holding row (we delete it when shares hit zero in sell).
  const avgCostCentiCents =
    holding.shares > 0n ? (holding.totalCashSpentCents * 100n) / holding.shares : 0n;
  return {
    id: holding.id,
    userId: holding.userId,
    stockId: holding.stockId,
    shares: holding.shares.toString(),
    totalCashSpentCents: holding.totalCashSpentCents.toString(),
    avgCostCentiCents: avgCostCentiCents.toString(),
    createdAt: holding.createdAt.toISOString(),
    updatedAt: holding.updatedAt.toISOString(),
  };
}

export type TradeDTO = {
  id: string;
  userId: string;
  stockId: string;
  type: 'BUY' | 'SELL';
  shares: string;
  pricePerShareCents: string;
  totalCents: string;
  feeCents: string;
  createdAt: string;
};

export function toTradeDTO(trade: Trade): TradeDTO {
  return {
    id: trade.id,
    userId: trade.userId,
    stockId: trade.stockId,
    type: trade.type,
    shares: trade.shares.toString(),
    pricePerShareCents: trade.pricePerShareCents.toString(),
    totalCents: trade.totalCents.toString(),
    feeCents: trade.feeCents.toString(),
    createdAt: trade.createdAt.toISOString(),
  };
}
