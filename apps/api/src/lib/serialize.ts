import { listingProgressPct, marketCapCents, priceCentiCents, priceCents } from '@stockwars/config';
import type { Holding, PrestigeTier, Stock, Trade, User } from '@stockwars/db';
import type { MeUser } from '@stockwars/types';
import { effectiveBadge } from '../services/badges.js';

/**
 * Strip clerkId and other internal fields before returning a user to the client.
 * BigInt cents are serialized as numeric strings so JSON survives them.
 *
 * `isVip` is supplied by the caller (computed once per request via the
 * isVip() service helper) — keeping it as a parameter here means this
 * pure serializer doesn't need to reach into the Subscription table.
 *
 * `prestigeBadges` is the live tier list (Mythic only included when
 * not revoked). Caller passes the array so we don't reach into the
 * UserBadge table from here.
 */
export function toMeUser(
  user: User,
  isVip: boolean,
  prestigeBadges: PrestigeTier[] = [],
): MeUser & { cashBalance: string } {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    cashBalance: user.cashBalance.toString() as unknown as MeUser['cashBalance'],
    isAdmin: user.isAdmin,
    // Phase 6 follow-up: watcher role surfaced so the web app can hide
    // write affordances for read-only admins.
    isWatcher: user.isWatcher,
    hasPurchasedStarterPack: user.hasPurchasedStarterPack,
    referralCode: user.referralCode,
    referralCount: user.referralCount,
    lastDailyClaimAt: user.lastDailyClaimAt,
    streakDays: user.streakDays,
    createdAt: user.createdAt,
    accountClaimedAt: user.accountClaimedAt,
    cosmeticUnlockedAt: user.cosmeticUnlockedAt,
    // Phase 6 follow-up: ban state surfaced for the BanOverlay. The
    // auth middleware lets /api/me through for banned users so the
    // client can render the overlay instead of being silently 403'd.
    isBanned: user.isBanned,
    banReason: user.banReason,
    activeBanUntil: user.activeBanUntil,
    // Phase 6.6: comment-only ban window. The BanOverlay also gates
    // on this so a comment ban becomes an impassable lockout end-to-
    // end (was previously letting the user navigate around it).
    commentBannedUntil: user.commentBannedUntil,
    // Phase 7 cosmetics + VIP entitlement.
    isVip,
    vipUsernameColor: user.vipUsernameColor,
    vipUsernameGlow: user.vipUsernameGlow,
    vipBadgeIds: user.vipBadgeIds,
    profileImageUrl: user.profileImageUrl,
    prestigeBadges,
    equippedBadge: user.equippedBadge,
    effectiveBadge: effectiveBadge(user.equippedBadge, prestigeBadges),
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
  // Phase 7: VIP creator persistence. `isVerified` is the lime-check
  // flag; the custom* fields drive the StockImage tile's color +
  // glyph and the optional 200-char description. Persisted across
  // creator's VIP lapses (intentional — punishing the stock for the
  // creator's payment lapse feels bad).
  isVerified: boolean;
  customColorPrimary: string | null;
  customColorAccent: string | null;
  customGlyphId: string | null;
  customDescription: string | null;
  /** VIP-uploaded stock tile image URL. When set, supersedes the
   *  color/glyph palette and the auto-generated default tile. */
  customImageUrl: string | null;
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
    // Listing is one-way: once `listedAt` is set, the stock stays
    // LISTED forever (no code path downgrades it; only an admin
    // force-delete sets REMOVED). Pin the progress to 100 in that
    // case so the UI doesn't slide a "graduated" progress bar back
    // down when the price drops on a listed stock — that read as
    // "unlisted" to a user even though the status was unchanged.
    listingProgressPct: stock.listedAt ? 100 : listingProgressPct(stock.cashIn),
    createdAt: stock.createdAt.toISOString(),
    lastTradedAt: stock.lastTradedAt.toISOString(),
    listedAt: stock.listedAt ? stock.listedAt.toISOString() : null,
    isVerified: stock.isVerified,
    customColorPrimary: stock.customColorPrimary,
    customColorAccent: stock.customColorAccent,
    customGlyphId: stock.customGlyphId,
    customDescription: stock.customDescription,
    customImageUrl: stock.customImageUrl,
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
  // Phase 6: FORCE_LIQUIDATION is a settlement row written by admin
  // force-delete actions. User-facing list endpoints filter to BUY|SELL
  // before serializing; this widens the type so the helper still works
  // for admin/audit views that include the settlement rows.
  type: 'BUY' | 'SELL' | 'FORCE_LIQUIDATION';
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
