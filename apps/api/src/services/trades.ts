import {
  CREATOR_MAX_HOLD_PCT,
  DAILY_EXTRACTION_CAP_CENTS,
  LISTING_THRESHOLD_CENTS,
  MIN_TRADE_CENTS,
  REFERRAL_REWARD_CENTS,
  TOTAL_SUPPLY,
  TRADING_FEE_PCT,
  VIP_TRADING_FEE_PCT,
  cashForBuyShares,
  cashForShares,
  priceCents,
  sharesForCash,
} from '@stockwars/config';
import type { Holding, Prisma, Stock } from '@stockwars/db';
import { generateUniqueReferralCode } from '../lib/codes.js';
import { recordEngagement } from '../lib/engagement.js';
import {
  CreatorCapExceededError,
  DailyExtractionExceededError,
  InsufficientHoldingError,
  InsufficientSellableValueError,
  MinTradeError,
  StockNotFoundError,
  StockNotTradableError,
  UserBannedError,
  UserNotFoundError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { hourBucket, weekStart } from '../lib/time-buckets.js';
import {
  type BroadcastTradeInput,
  broadcastNotificationNew,
  broadcastStockUpdate,
} from '../sockets/broadcast.js';
import { applyBalanceChange } from './balance.js';
import { invalidateDiscoveryCache } from './discovery.js';
import {
  type PendingNotification,
  notifyReferralPayout,
  notifyTradeOnYourStock,
} from './notifications.js';

/**
 * Tiny inline cents → "$X.XX" used only to compose the
 * notification preview string. We don't pull in api-client (the api
 * package doesn't depend on it) and don't need the compact-suffix
 * ladder here.
 */
function formatCentsForPreview(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}

export type TradeMode = 'cash' | 'shares';

export type ExecuteTradeInput = {
  userId: string;
  stockId: string;
  mode: TradeMode;
  amount: bigint;
  /**
   * Client-supplied idempotency key. When present, the same key replays the
   * stored result instead of re-executing — defends against React Strict-Mode
   * double-fires and rage-clicks. Omit it for server-internal callers (tests,
   * scripts) that don't need replay.
   */
  idempotencyKey?: string;
};

export type ExecuteTradeResult = {
  stock: Stock;
  holding: Holding | null;
  trade: {
    id: string;
    type: 'BUY' | 'SELL';
    shares: bigint;
    pricePerShareCents: bigint;
    totalCents: bigint;
    feeCents: bigint;
  };
  newBalanceCents: bigint;
  graduated: boolean;
  referralPaid: boolean;
  /**
   * Phase 5: only true on SELLs that cleared BOTH thresholds
   * (realized P&L ≥ TRADE_WIN_MIN_PROFIT_CENTS AND ≥ TRADE_WIN_MIN_RETURN_PCT
   * of cost basis). The route serializes this through to the client
   * which uses it to fire the trade-win share modal.
   */
  winShareEligible: boolean;
  /** Phase 5: signed cents on SELLs, null on BUYs and on legacy SELLs
   * where the cost-basis row is missing. Surfaces here so the share
   * modal can render the headline +$X amount without a follow-up fetch. */
  realizedPnlCents: bigint | null;
};

/**
 * Phase 5: thresholds for the trade-win share moment. BOTH must clear
 * for `winShareEligible` to flip to true. Tuned together: a $50 floor
 * keeps the noise out (a $7 win on a $1k position is real but not
 * brag-worthy), and the 25% return floor stops a $50 win on a $1M
 * position from triggering the modal (technically a profit, but a
 * rounding-error ratio — sharing it would feel cringe).
 *
 * Both thresholds applied to the SOLD portion only — partial sells
 * compute realized P&L on the shares that actually exited, not on
 * the full original position.
 */
const TRADE_WIN_MIN_PROFIT_CENTS = 500_000n; // $5,000
const TRADE_WIN_MIN_RETURN_PCT = 25n; // basis points: 25%

function isWinShareEligible(realizedCents: bigint, soldCostBasisCents: bigint): boolean {
  if (realizedCents < TRADE_WIN_MIN_PROFIT_CENTS) return false;
  if (soldCostBasisCents <= 0n) return false;
  // realized * 100 / cost >= 25 → realized >= 0.25 * cost.
  return realizedCents * 100n >= TRADE_WIN_MIN_RETURN_PCT * soldCostBasisCents;
}

const VIP_GATE = false; // Phase 7 — until then everyone pays the standard fee.

function feeBpsForUser(_isVip: boolean): bigint {
  // Convert percentage → basis points so we stay in BigInt math. 3% → 300, 1% → 100.
  const pct = _isVip ? VIP_TRADING_FEE_PCT : TRADING_FEE_PCT;
  return BigInt(Math.round(pct * 10_000));
}

/** Round-up multiplication: ceil(amount * bps / 10_000). Fees favor protocol. */
function feeOnCents(amountCents: bigint, bps: bigint): bigint {
  if (amountCents <= 0n || bps <= 0n) return 0n;
  return (amountCents * bps + 9_999n) / 10_000n;
}

function assertTradable(stock: { status: Stock['status'] }): void {
  if (stock.status !== 'ACTIVE' && stock.status !== 'LISTED') {
    throw new StockNotTradableError(stock.status);
  }
}

/**
 * Translate an optional idempotency key into the deterministic Trade row id
 * we'll insert. The key is the client-supplied UUID; we prefix it so we don't
 * collide with other id namespaces. Without a key we fall through to a random
 * tradeId, which means no replay protection — fine for server-internal callers.
 */
function tradeIdFor(idempotencyKey: string | undefined): string {
  if (idempotencyKey) return `trade_idem_${idempotencyKey.replace(/[^A-Za-z0-9_-]/g, '')}`;
  return createTradeId();
}

/**
 * If a Trade row with this id already exists, reconstruct the same response
 * shape we'd return from a fresh execution. Used to dedupe rage-clicks and
 * Strict-Mode double-fires without re-running the curve update or balance
 * mutations.
 */
async function replayTrade(
  tx: Prisma.TransactionClient,
  tradeId: string,
): Promise<ExecuteTradeResult | null> {
  const existing = await tx.trade.findUnique({ where: { id: tradeId } });
  if (!existing) return null;
  const [stock, holding, user] = await Promise.all([
    tx.stock.findUniqueOrThrow({ where: { id: existing.stockId } }),
    tx.holding.findUnique({
      where: { userId_stockId: { userId: existing.userId, stockId: existing.stockId } },
    }),
    tx.user.findUniqueOrThrow({
      where: { id: existing.userId },
      select: { cashBalance: true },
    }),
  ]);
  return {
    stock,
    holding,
    trade: {
      id: existing.id,
      type: existing.type,
      shares: existing.shares,
      pricePerShareCents: existing.pricePerShareCents,
      totalCents: existing.totalCents,
      feeCents: existing.feeCents,
    },
    newBalanceCents: user.cashBalance,
    // graduated/referralPaid/winShareEligible only make sense at the
    // moment of the original trade; replays are quiet by definition so
    // the client doesn't re-fire toasts or the trade-win modal.
    graduated: false,
    referralPaid: false,
    winShareEligible: false,
    realizedPnlCents: null,
  };
}

async function loadUserOrThrow(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<{
  id: string;
  username: string;
  isBanned: boolean;
  banReason: string | null;
  hasFirstTrade: boolean;
  referredByUserId: string | null;
}> {
  const u = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      isBanned: true,
      banReason: true,
      engagementMilestones: true,
      referredByUserId: true,
    },
  });
  if (!u) throw new UserNotFoundError(userId);
  if (u.isBanned) throw new UserBannedError(u.id, u.banReason);
  const milestones = (u.engagementMilestones ?? {}) as Record<string, string>;
  return {
    id: u.id,
    username: u.username,
    isBanned: u.isBanned,
    banReason: u.banReason,
    hasFirstTrade: Boolean(milestones.first_trade),
    referredByUserId: u.referredByUserId,
  };
}

export async function executeBuy(input: ExecuteTradeInput): Promise<ExecuteTradeResult> {
  const { result, broadcast, pendingNotifications } = await prisma.$transaction(
    async (
      tx,
    ): Promise<{
      result: ExecuteTradeResult;
      broadcast: BroadcastTradeInput | null;
      pendingNotifications: PendingNotification[];
    }> => {
      const tradeId = tradeIdFor(input.idempotencyKey);
      if (input.idempotencyKey) {
        const replay = await replayTrade(tx, tradeId);
        if (replay) return { result: replay, broadcast: null, pendingNotifications: [] };
      }

      const stock = await tx.stock.findUnique({ where: { id: input.stockId } });
      if (!stock) throw new StockNotFoundError(input.stockId);
      assertTradable(stock);

      const user = await loadUserOrThrow(tx, input.userId);
      const feeBps = feeBpsForUser(VIP_GATE);

      // Resolve mode → (cashSpent excluding fee, shares delivered).
      let shares: bigint;
      let cashCents: bigint; // cash that lands in the bonding curve (excludes fee)
      if (input.mode === 'cash') {
        // input.amount is the TOTAL the user is willing to pay (cash + fee).
        // Solve: amount = cash + ceil(cash * bps / 10000) → cash ≈ amount * 10000 / (10000 + bps)
        // We round cash DOWN so the fee+cash sum can never exceed amount.
        cashCents = (input.amount * 10_000n) / (10_000n + feeBps);
        if (cashCents < MIN_TRADE_CENTS) {
          throw new MinTradeError(cashCents, MIN_TRADE_CENTS);
        }
        shares = sharesForCash(stock.cashIn, stock.sharesOut, cashCents);
        if (shares <= 0n) {
          throw new MinTradeError(cashCents, MIN_TRADE_CENTS);
        }
      } else {
        shares = input.amount;
        if (shares <= 0n) throw new MinTradeError(0n, MIN_TRADE_CENTS);
        cashCents = cashForBuyShares(stock.cashIn, stock.sharesOut, shares);
        if (cashCents < MIN_TRADE_CENTS) {
          throw new MinTradeError(cashCents, MIN_TRADE_CENTS);
        }
      }

      const feeCents = feeOnCents(cashCents, feeBps);
      const totalDebitCents = cashCents + feeCents;

      // Anti-collusion: creator cannot push their own holdings above 30% of supply.
      if (stock.creatorId === user.id) {
        const existing = await tx.holding.findUnique({
          where: { userId_stockId: { userId: user.id, stockId: stock.id } },
          select: { shares: true },
        });
        const maxShares =
          (TOTAL_SUPPLY * BigInt(Math.round(CREATOR_MAX_HOLD_PCT * 10_000))) / 10_000n;
        const projected = (existing?.shares ?? 0n) + shares;
        if (projected > maxShares) {
          throw new CreatorCapExceededError(projected, maxShares);
        }
      }

      // Debit user balance via the single source of truth. The guarded UPDATE
      // inside applyBalanceChange handles the insufficient-funds race.
      const { newBalanceCents } = await applyBalanceChange(
        {
          userId: user.id,
          amountCents: -totalDebitCents,
          reason: 'TRADE_BUY',
          externalRef: `trade:${tradeId}`,
          metadata: {
            stockId: stock.id,
            shares: shares.toString(),
            cashCents: cashCents.toString(),
            feeCents: feeCents.toString(),
          },
        },
        tx,
      );

      // Burn the fee. No system account — the cents simply leave the
      // economy. We still record a Transaction row for the audit trail
      // (separate from the trade debit so PLATFORM_FEE shows up in
      // accounting reports).
      if (feeCents > 0n) {
        await tx.transaction.create({
          data: {
            userId: user.id,
            amountCents: 0n, // already debited as part of the trade above
            balanceBeforeCents: newBalanceCents,
            balanceAfterCents: newBalanceCents,
            reason: 'PLATFORM_FEE',
            externalRef: `fee:${tradeId}`,
            metadata: { tradeId, stockId: stock.id, feeCents: feeCents.toString() },
          },
        });
      }

      const updatedStock = await tx.stock.update({
        where: { id: stock.id },
        data: {
          cashIn: { increment: cashCents },
          sharesOut: { increment: shares },
          volume24hCents: { increment: cashCents },
          lastTradedAt: new Date(),
        },
      });

      // Listing graduation — fire exactly once. Idempotent because we gate
      // on listedAt being null in the WHERE clause.
      let graduated = false;
      let postGraduateStock = updatedStock;
      if (!updatedStock.listedAt && updatedStock.cashIn >= LISTING_THRESHOLD_CENTS) {
        const upd = await tx.stock.updateMany({
          where: { id: stock.id, listedAt: null },
          data: { status: 'LISTED', listedAt: new Date() },
        });
        if (upd.count === 1) {
          graduated = true;
          postGraduateStock = await tx.stock.findUniqueOrThrow({ where: { id: stock.id } });
        }
      }

      // Holding upsert tracks `totalCashSpentCents` — the cumulative cash
      // (excluding fees) the user has spent acquiring their currently-held
      // shares. Avg cost is derived at display time as
      // totalCashSpentCents / shares with the formatPrice precision ladder,
      // so we never round per-share prices into integer cents server-side.
      //
      // Phase 4: parallel `costBasisCents` accumulator INCLUDES the fee
      // paid on this buy. That field exists specifically so realized P&L
      // on a no-movement round-trip equals -(buyFee + sellFee), not just
      // -sellFee. The two fields answer different questions: avg-cost
      // display uses `totalCashSpentCents`, realized P&L math uses
      // `costBasisCents`.
      const buyCostBasisDelta = cashCents + feeCents;
      const existingHolding = await tx.holding.findUnique({
        where: { userId_stockId: { userId: user.id, stockId: stock.id } },
      });
      let holding: Holding;
      let priorHolderCount: number | null = null;
      if (existingHolding) {
        const totalShares = existingHolding.shares + shares;
        const totalCashSpent = existingHolding.totalCashSpentCents + cashCents;
        const totalCostBasis = existingHolding.costBasisCents + buyCostBasisDelta;
        holding = await tx.holding.update({
          where: { id: existingHolding.id },
          data: {
            shares: totalShares,
            totalCashSpentCents: totalCashSpent,
            costBasisCents: totalCostBasis,
          },
        });
      } else {
        priorHolderCount = postGraduateStock.holderCount;
        holding = await tx.holding.create({
          data: {
            userId: user.id,
            stockId: stock.id,
            shares,
            totalCashSpentCents: cashCents,
            costBasisCents: buyCostBasisDelta,
          },
        });
      }
      if (priorHolderCount !== null) {
        await tx.stock.update({
          where: { id: stock.id },
          data: { holderCount: { increment: 1 } },
        });
        postGraduateStock = await tx.stock.findUniqueOrThrow({ where: { id: stock.id } });
      }

      const fillPrice = (cashCents + shares - 1n) / shares;
      const trade = await tx.trade.create({
        data: {
          id: tradeId,
          userId: user.id,
          stockId: stock.id,
          type: 'BUY',
          shares,
          pricePerShareCents: fillPrice,
          totalCents: cashCents,
          feeCents,
        },
      });

      await tx.priceHistory.create({
        data: {
          stockId: stock.id,
          priceCents: priceCents(postGraduateStock.cashIn, postGraduateStock.sharesOut),
        },
      });

      // Track the cashIn high-water mark. ATH price is derived on read as
      // priceCents(maxCashInCents) so it never gets stuck at an integer-cent
      // approximation of an old peak. Only ratchets up — sells don't move it.
      if (postGraduateStock.cashIn > postGraduateStock.maxCashInCents) {
        await tx.stock.update({
          where: { id: stock.id },
          data: { maxCashInCents: postGraduateStock.cashIn },
        });
        postGraduateStock = { ...postGraduateStock, maxCashInCents: postGraduateStock.cashIn };
      }

      // Phase 4: roll the trade into the per-stock per-hour window
      // bucket used by trending + weekly-stocks leaderboard. Volume
      // is signed-positive on both sides (buys AND sells contribute)
      // because the trending signal is "money moving through this
      // stock", not net direction.
      await upsertStockTradeWindow(tx, stock.id, cashCents);

      // Engagement + referral bonus.
      const referralOutcome = await maybePayReferralBonus(tx, user);
      await recordEngagement(user.id, 'first_trade', tx);

      // Fan out a single in-app notification to the stock's creator.
      // No-op when buyer === creator, when the creator has muted the
      // BUY_ON_YOUR_STOCK kind, or the master notifications switch
      // is off (all enforced inside notifyTradeOnYourStock).
      const tradeNotifications = await notifyTradeOnYourStock(tx, {
        creatorUserId: postGraduateStock.creatorId,
        traderUserId: user.id,
        traderName: user.username,
        stockId: postGraduateStock.id,
        stockTicker: postGraduateStock.ticker,
        type: 'BUY',
        preview: `@${user.username} bought ${formatCentsForPreview(cashCents)} of $${postGraduateStock.ticker}`,
      });
      const pendingNotifications = [...tradeNotifications, ...referralOutcome.pendingNotifications];

      const result: ExecuteTradeResult = {
        stock: postGraduateStock,
        holding,
        trade: {
          id: trade.id,
          type: 'BUY',
          shares,
          pricePerShareCents: fillPrice,
          totalCents: cashCents,
          feeCents,
        },
        newBalanceCents,
        graduated,
        referralPaid: referralOutcome.paid,
        winShareEligible: false,
        realizedPnlCents: null,
      };
      const broadcast: BroadcastTradeInput = {
        stock: postGraduateStock,
        trade: {
          id: trade.id,
          type: 'BUY',
          totalCents: cashCents,
          createdAt: trade.createdAt,
        },
        user: { id: user.id, username: user.username },
      };
      return { result, broadcast, pendingNotifications };
    },
    { isolationLevel: 'Serializable' },
  );

  if (broadcast) await broadcastStockUpdate(broadcast);
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  // Drop the markets-list cache so the next visit reads the fresh
  // post-trade price + 24h change. Without this, /stocks could show
  // a 60-second-stale price while /s/[ticker] shows the live one —
  // the inconsistency surfaced as "$0.1551 in markets, $0.2289 on
  // detail" right after a big trade.
  invalidateDiscoveryCache();
  return result;
}

export async function executeSell(input: ExecuteTradeInput): Promise<ExecuteTradeResult> {
  const { result, broadcast, pendingNotifications } = await prisma.$transaction(
    async (
      tx,
    ): Promise<{
      result: ExecuteTradeResult;
      broadcast: BroadcastTradeInput | null;
      pendingNotifications: PendingNotification[];
    }> => {
      const tradeId = tradeIdFor(input.idempotencyKey);
      if (input.idempotencyKey) {
        const replay = await replayTrade(tx, tradeId);
        if (replay) return { result: replay, broadcast: null, pendingNotifications: [] };
      }

      const stock = await tx.stock.findUnique({ where: { id: input.stockId } });
      if (!stock) throw new StockNotFoundError(input.stockId);
      assertTradable(stock);

      const user = await loadUserOrThrow(tx, input.userId);
      const feeBps = feeBpsForUser(VIP_GATE);

      const existingHolding = await tx.holding.findUnique({
        where: { userId_stockId: { userId: user.id, stockId: stock.id } },
      });
      if (!existingHolding || existingHolding.shares <= 0n) {
        throw new InsufficientHoldingError(existingHolding?.shares ?? 0n, 0n);
      }

      // Resolve mode → shares to sell. For 'cash' mode the binary search is
      // bounded by the user's holding, not stock.sharesOut — that way we can
      // distinguish "you don't own enough" (InsufficientSellableValueError,
      // includes max sellable) from "your shares can fill it" (proceed).
      let shares: bigint;
      if (input.mode === 'shares') {
        shares = input.amount;
      } else {
        const maxGross = cashForShares(stock.cashIn, stock.sharesOut, existingHolding.shares);
        if (input.amount > maxGross) {
          // What can they actually take home (post-fee)? That's what the
          // "Sell max instead" affordance will pre-fill on the client.
          const maxFee = feeOnCents(maxGross, feeBps);
          const maxNet = maxGross - maxFee;
          throw new InsufficientSellableValueError(maxNet, input.amount);
        }
        shares = sharesNeededToReturnAtLeast(
          stock.cashIn,
          stock.sharesOut,
          input.amount,
          existingHolding.shares,
        );
      }
      if (shares <= 0n) throw new MinTradeError(0n, MIN_TRADE_CENTS);
      if (shares > existingHolding.shares) {
        throw new InsufficientHoldingError(existingHolding.shares, shares);
      }

      const grossCashCents = cashForShares(stock.cashIn, stock.sharesOut, shares);
      if (grossCashCents < MIN_TRADE_CENTS) {
        throw new MinTradeError(grossCashCents, MIN_TRADE_CENTS);
      }

      const feeCents = feeOnCents(grossCashCents, feeBps);
      const netCashCents = grossCashCents - feeCents;

      // Anti-collusion: daily extraction cap on the creator. Sum sells in
      // the last 24h for THIS stock by the creator (gross, not net).
      if (stock.creatorId === user.id) {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const recent = await tx.trade.aggregate({
          where: {
            userId: user.id,
            stockId: stock.id,
            type: 'SELL',
            createdAt: { gte: since },
          },
          _sum: { totalCents: true },
        });
        const soldToday = recent._sum.totalCents ?? 0n;
        if (soldToday + grossCashCents > DAILY_EXTRACTION_CAP_CENTS) {
          throw new DailyExtractionExceededError(
            soldToday,
            grossCashCents,
            DAILY_EXTRACTION_CAP_CENTS,
          );
        }
      }

      // Update curve state first so the post-trade price reflects the sell.
      const updatedStock = await tx.stock.update({
        where: { id: stock.id },
        data: {
          cashIn: { decrement: grossCashCents },
          sharesOut: { decrement: shares },
          volume24hCents: { increment: grossCashCents },
          lastTradedAt: new Date(),
        },
      });

      // Update holding (delete if zero). Avg cost stays stable across partial
      // sells: if we sold X of N shares, scale totalCashSpentCents by
      // (N - X) / N. That keeps display avg cost == what the user originally
      // paid per share they STILL hold. Selling everything zeroes it out;
      // the holding row is then deleted entirely.
      //
      // Phase 4: also scale `costBasisCents` proportionally. Realized P&L
      // for THIS sell is computed from the SOLD portion of cost basis BEFORE
      // we scale, then persisted to the RealizedPnl table for the weekly
      // traders board. Full liquidation pins both fields to 0n to bleed off
      // any BigInt rounding drift accumulated across many partial sells.
      const soldCostBasis = (existingHolding.costBasisCents * shares) / existingHolding.shares;
      const realizedCents = netCashCents - soldCostBasis;
      let holding: Holding | null = null;
      const remaining = existingHolding.shares - shares;
      if (remaining <= 0n) {
        await tx.holding.delete({ where: { id: existingHolding.id } });
        await tx.stock.update({
          where: { id: stock.id },
          data: { holderCount: { decrement: 1 } },
        });
      } else {
        // BigInt-safe proportional scale: multiply first, then divide. Floors
        // by integer division — the dust drops out of cost basis, which
        // benefits the user (slightly lower avg cost on the kept shares).
        const scaledTotalCashSpent =
          (existingHolding.totalCashSpentCents * remaining) / existingHolding.shares;
        const scaledCostBasis =
          (existingHolding.costBasisCents * remaining) / existingHolding.shares;
        holding = await tx.holding.update({
          where: { id: existingHolding.id },
          data: {
            shares: remaining,
            totalCashSpentCents: scaledTotalCashSpent,
            costBasisCents: scaledCostBasis,
          },
        });
      }

      // Persist realized P&L for the weekly traders leaderboard. The row
      // gets bucketed into the Sunday-00:00-UTC start of the week the sell
      // happened in; the leaderboard query just sums by (userId,
      // weekStart === current week). Rows live forever — board filters
      // by weekStart, never deletes.
      await tx.realizedPnl.create({
        data: {
          userId: user.id,
          stockId: stock.id,
          amountCents: realizedCents,
          weekStart: weekStart(),
        },
      });

      // Credit net cash to the user.
      const { newBalanceCents } = await applyBalanceChange(
        {
          userId: user.id,
          amountCents: netCashCents,
          reason: 'TRADE_SELL',
          externalRef: `trade:${tradeId}`,
          metadata: {
            stockId: stock.id,
            shares: shares.toString(),
            grossCashCents: grossCashCents.toString(),
            feeCents: feeCents.toString(),
          },
        },
        tx,
      );

      if (feeCents > 0n) {
        await tx.transaction.create({
          data: {
            userId: user.id,
            amountCents: 0n,
            balanceBeforeCents: newBalanceCents,
            balanceAfterCents: newBalanceCents,
            reason: 'PLATFORM_FEE',
            externalRef: `fee:${tradeId}`,
            metadata: { tradeId, stockId: stock.id, feeCents: feeCents.toString() },
          },
        });
      }

      const fillPrice = (grossCashCents + shares - 1n) / shares;
      const trade = await tx.trade.create({
        data: {
          id: tradeId,
          userId: user.id,
          stockId: stock.id,
          type: 'SELL',
          shares,
          pricePerShareCents: fillPrice,
          totalCents: grossCashCents,
          feeCents,
        },
      });

      await tx.priceHistory.create({
        data: {
          stockId: stock.id,
          priceCents: priceCents(updatedStock.cashIn, updatedStock.sharesOut),
        },
      });

      // Phase 4: roll the sell into the per-stock per-hour trending
      // bucket. Same as buy-side — we contribute |grossCashCents|
      // because the trending signal is direction-agnostic.
      await upsertStockTradeWindow(tx, stock.id, grossCashCents);

      const referralOutcome = await maybePayReferralBonus(tx, user);
      await recordEngagement(user.id, 'first_trade', tx);

      const finalStock = await tx.stock.findUniqueOrThrow({ where: { id: stock.id } });

      // Mirror buy-side fan-out: notify the stock creator on a sell.
      // Notification preview uses NET cash (what the seller actually
      // received post-fee) since that's the more honest "value
      // extracted from your stock" signal for the creator.
      const tradeNotifications = await notifyTradeOnYourStock(tx, {
        creatorUserId: finalStock.creatorId,
        traderUserId: user.id,
        traderName: user.username,
        stockId: finalStock.id,
        stockTicker: finalStock.ticker,
        type: 'SELL',
        preview: `@${user.username} sold ${formatCentsForPreview(netCashCents)} of $${finalStock.ticker}`,
      });
      const pendingNotifications = [...tradeNotifications, ...referralOutcome.pendingNotifications];

      const result: ExecuteTradeResult = {
        stock: finalStock,
        holding,
        trade: {
          id: trade.id,
          type: 'SELL',
          shares,
          pricePerShareCents: fillPrice,
          totalCents: grossCashCents,
          feeCents,
        },
        newBalanceCents,
        graduated: false,
        referralPaid: referralOutcome.paid,
        winShareEligible: isWinShareEligible(realizedCents, soldCostBasis),
        realizedPnlCents: realizedCents,
      };
      const broadcast: BroadcastTradeInput = {
        stock: finalStock,
        trade: {
          id: trade.id,
          type: 'SELL',
          totalCents: grossCashCents,
          createdAt: trade.createdAt,
        },
        user: { id: user.id, username: user.username },
      };
      return { result, broadcast, pendingNotifications };
    },
    { isolationLevel: 'Serializable' },
  );

  if (broadcast) await broadcastStockUpdate(broadcast);
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  // Drop the markets-list cache so the next visit reads the fresh
  // post-trade price + 24h change. Without this, /stocks could show
  // a 60-second-stale price while /s/[ticker] shows the live one —
  // the inconsistency surfaced as "$0.1551 in markets, $0.2289 on
  // detail" right after a big trade.
  invalidateDiscoveryCache();
  return result;
}

/**
 * Pay out the deferred referral bonus on the user's first trade. Both the
 * referrer and the referred user receive REFERRAL_REWARD_CENTS. Idempotent
 * via externalRef so a second call is a no-op.
 *
 * Returns `{ paid }` plus any pending notifications to broadcast after the
 * outer trade transaction commits (Phase 5: a REFERRAL_PAID bell row to
 * the referrer so the +$5,000 they just received is connected to the link
 * they shared instead of looking like a silent balance change).
 */
async function maybePayReferralBonus(
  tx: Prisma.TransactionClient,
  user: { id: string; username: string; hasFirstTrade: boolean; referredByUserId: string | null },
): Promise<{ paid: boolean; pendingNotifications: PendingNotification[] }> {
  if (user.hasFirstTrade) return { paid: false, pendingNotifications: [] };
  if (!user.referredByUserId) return { paid: false, pendingNotifications: [] };

  const referrer = await tx.user.findUnique({
    where: { id: user.referredByUserId },
    select: { id: true, isBanned: true },
  });
  if (!referrer || referrer.isBanned) return { paid: false, pendingNotifications: [] };

  const refKey = `referral:${user.id}`;
  const existing = await tx.transaction.findUnique({ where: { externalRef: refKey } });
  if (existing) return { paid: false, pendingNotifications: [] };

  await applyBalanceChange(
    {
      userId: user.id,
      amountCents: REFERRAL_REWARD_CENTS,
      reason: 'REFERRAL_BONUS',
      externalRef: refKey,
      metadata: { side: 'referred', referrerId: referrer.id },
    },
    tx,
  );
  await applyBalanceChange(
    {
      userId: referrer.id,
      amountCents: REFERRAL_REWARD_CENTS,
      reason: 'REFERRAL_BONUS',
      externalRef: `referral_payer:${user.id}`,
      // Snapshot the referred user's username at payout time so the
      // referrer's `/refer` page can still surface a meaningful name
      // even if the source User row later disappears (manual cleanup,
      // schema migration, hard delete in a dev DB). The route's
      // recovery ladder reads this before falling back to the
      // REFERRAL_PAID notification's actorName, then to "deleted".
      metadata: {
        side: 'referrer',
        referredId: user.id,
        referredUsername: user.username,
      },
    },
    tx,
  );
  // Rotate the referrer's code — referral links are single-use. Once
  // a code has paid out, the link the referrer originally shared
  // becomes invalid; any future inbound clicks resolve to "code not
  // recognized" and the referrer's profile/refer surfaces show the
  // freshly-minted replacement. Stops the same link from being
  // shared in perpetuity to print unlimited bonuses.
  const newCode = await generateUniqueReferralCode(tx);
  await tx.user.update({
    where: { id: referrer.id },
    data: {
      referralCount: { increment: 1 },
      referralCode: newCode,
    },
  });
  const pending = await notifyReferralPayout(tx, {
    referrerUserId: referrer.id,
    referredUserId: user.id,
    referredUserName: user.username,
    bonusCents: REFERRAL_REWARD_CENTS,
  });
  return { paid: true, pendingNotifications: pending };
}

/**
 * Binary search for the smallest share count whose `cashForShares` value
 * meets `targetCashCents`. Bounded above by `maxShares` (the user's holding)
 * so callers can pre-check feasibility separately and throw a richer error
 * than this function would.
 *
 * Precondition: the caller has already verified that `maxShares` can satisfy
 * the target (i.e. `cashForShares(..., maxShares) >= targetCashCents`).
 */
function sharesNeededToReturnAtLeast(
  currentCashIn: bigint,
  currentSharesOut: bigint,
  targetCashCents: bigint,
  maxShares: bigint,
): bigint {
  if (targetCashCents <= 0n) return 0n;
  let lo = 1n;
  let hi = maxShares;
  if (hi <= 0n) return 0n;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    const got = cashForShares(currentCashIn, currentSharesOut, mid);
    if (got >= targetCashCents) {
      hi = mid;
    } else {
      lo = mid + 1n;
    }
  }
  return lo;
}

/**
 * Generate a stable id we can use BOTH as the Trade row id and as the
 * externalRef suffix on the linked Transaction rows. We use a Prisma cuid
 * via a throwaway create call in tests, but for simplicity here we delegate
 * to crypto.randomUUID and accept that Trade.id is not technically a cuid
 * (Prisma still accepts the override since we're providing the id ourselves).
 */
function createTradeId(): string {
  return `trade_${cryptoRandom()}`;
}

function cryptoRandom(): string {
  // Avoid a top-level node:crypto import for testability — use the global
  // crypto.randomUUID exposed by Node 20+.
  return globalThis.crypto.randomUUID().replace(/-/g, '');
}

/**
 * Phase 4: increment the (stockId, hourBucket(now)) row in
 * StockTradeWindow by `cashCents` and bump tradeCount. Powers
 * trending discovery + weekly stocks board without scanning the
 * Trade audit log on every read. Runs inside the trade transaction
 * so the window is consistent with what actually executed.
 *
 * Uses Prisma upsert against the @@unique([stockId, hourBucket])
 * constraint — no read-then-write race window.
 */
async function upsertStockTradeWindow(
  tx: Prisma.TransactionClient,
  stockId: string,
  cashCents: bigint,
): Promise<void> {
  if (cashCents <= 0n) return;
  const bucket = hourBucket();
  await tx.stockTradeWindow.upsert({
    where: { stockId_hourBucket: { stockId, hourBucket: bucket } },
    create: {
      stockId,
      hourBucket: bucket,
      cashFlowCents: cashCents,
      tradeCount: 1,
    },
    update: {
      cashFlowCents: { increment: cashCents },
      tradeCount: { increment: 1 },
    },
  });
}
