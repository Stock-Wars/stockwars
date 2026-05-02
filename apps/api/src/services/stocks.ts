import {
  CREATOR_INITIAL_BUYIN_CENTS,
  MAX_STOCKS_PER_MONTH_FREE,
  STOCK_CREATION_COOLDOWN_MS,
  STOCK_CREATION_COST_CENTS,
  TOTAL_SUPPLY,
  sharesForCash,
} from '@stockwars/config';
import type { Holding, Stock } from '@stockwars/db';
import { recordEngagement } from '../lib/engagement.js';
import {
  CooldownActiveError,
  MonthlyLimitReachedError,
  ProfanityRejectedError,
  TickerTakenError,
  UserBannedError,
  UserNotFoundError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { containsProfanity } from '../lib/profanity.js';
import { hourBucket } from '../lib/time-buckets.js';
import { applyBalanceChange } from './balance.js';

export type CreateStockInput = {
  userId: string;
  ticker: string;
  displayName: string;
  description?: string | null;
};

export type CreateStockResult = {
  stock: Stock;
  holding: Holding;
  newBalanceCents: bigint;
};

function startOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/**
 * Atomic stock-creation. Charges the burn fee, opens the stock, applies the
 * creator buy-in, and records engagement — all inside a single Prisma
 * `$transaction` so a partial failure can never leave the user a stock with
 * no buy-in (or vice versa). Per-trade balance mutations route through
 * `applyBalanceChange()` for audit logging and idempotency.
 *
 * Phase 7 will introduce VIP status; until then everyone uses the free
 * monthly cap.
 */
export async function createStock(input: CreateStockInput): Promise<CreateStockResult> {
  const tickerUpper = input.ticker.toUpperCase().trim();
  const displayName = input.displayName.trim();
  const description = input.description?.trim() || null;

  if (containsProfanity(tickerUpper)) throw new ProfanityRejectedError('ticker');
  if (containsProfanity(displayName)) throw new ProfanityRejectedError('displayName');
  if (description && containsProfanity(description))
    throw new ProfanityRejectedError('description');

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, isBanned: true, banReason: true },
  });
  if (!user) throw new UserNotFoundError(input.userId);
  if (user.isBanned) throw new UserBannedError(user.id, user.banReason);

  const now = new Date();
  const monthStart = startOfMonth(now);

  // Check the cooldown and monthly limit OUTSIDE the transaction first to
  // fail fast — these are read-only and don't need atomic gating because
  // the worst case (a sibling creation lands between this read and the
  // create) costs the user $1k in fees, which they can recover by appealing.
  // The hard atomic invariant we DO protect (in the transaction below) is
  // the balance debit + insertion ordering.
  const monthlyCount = await prisma.stock.count({
    where: { creatorId: user.id, createdAt: { gte: monthStart } },
  });
  // VIP gating not yet implemented — everyone is on the free tier.
  const monthlyLimit = MAX_STOCKS_PER_MONTH_FREE;
  if (monthlyCount >= monthlyLimit) {
    throw new MonthlyLimitReachedError(monthlyCount, monthlyLimit);
  }
  const lastCreated = await prisma.stock.findFirst({
    where: { creatorId: user.id },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (lastCreated) {
    const sinceMs = now.getTime() - lastCreated.createdAt.getTime();
    if (sinceMs < STOCK_CREATION_COOLDOWN_MS) {
      throw new CooldownActiveError(STOCK_CREATION_COOLDOWN_MS - sinceMs);
    }
  }

  // Ticker uniqueness has a unique index in Postgres — we still pre-check
  // for a friendlier error than the raw P2002 throw.
  const existing = await prisma.stock.findUnique({ where: { ticker: tickerUpper } });
  if (existing) throw new TickerTakenError(tickerUpper);

  return prisma.$transaction(
    async (tx) => {
      // Re-check uniqueness inside the transaction to close the race window.
      const dup = await tx.stock.findUnique({ where: { ticker: tickerUpper } });
      if (dup) throw new TickerTakenError(tickerUpper);

      // Burn the $1,000 creation fee. externalRef ties to the eventual stock
      // id, so we generate the id ahead of time via cuid-emitting create.
      const stock = await tx.stock.create({
        data: {
          ticker: tickerUpper,
          displayName,
          description,
          creatorId: user.id,
          cashIn: 0n,
          sharesOut: 0n,
          maxCashInCents: 0n,
          volume24hCents: 0n,
          holderCount: 0,
          status: 'ACTIVE',
        },
      });

      await applyBalanceChange(
        {
          userId: user.id,
          amountCents: -STOCK_CREATION_COST_CENTS,
          reason: 'STOCK_CREATION_FEE',
          externalRef: `stock_creation:${stock.id}`,
          metadata: { stockId: stock.id, ticker: tickerUpper },
        },
        tx,
      );

      // Apply the creator's $500 buy-in via the bonding curve at fresh state.
      const initialShares = sharesForCash(0n, 0n, CREATOR_INITIAL_BUYIN_CENTS);
      // The marginal price of a brand-new stock is so low that $500 buys
      // tens of thousands of shares — well under the 30% cap, so no need
      // to enforce CREATOR_MAX_HOLD_PCT here.
      if (initialShares <= 0n || initialShares >= TOTAL_SUPPLY) {
        throw new Error('createStock: bonding curve produced invalid initial shares');
      }

      // Creator buy-in is a real cash-in event that moves the curve, so we
      // count it toward 24h volume — keeps the volume figure consistent with
      // the trades feed, which already shows this row as a BUY. Same buy-in
      // also seeds the cashIn high-water mark.
      const updatedStock = await tx.stock.update({
        where: { id: stock.id },
        data: {
          cashIn: { increment: CREATOR_INITIAL_BUYIN_CENTS },
          sharesOut: { increment: initialShares },
          volume24hCents: { increment: CREATOR_INITIAL_BUYIN_CENTS },
          maxCashInCents: CREATOR_INITIAL_BUYIN_CENTS,
          holderCount: 1,
          lastTradedAt: new Date(),
        },
      });

      const holding = await tx.holding.create({
        data: {
          userId: user.id,
          stockId: stock.id,
          shares: initialShares,
          // Cost basis is the cash that went on the curve (no fee on the
          // creator buy-in). Avg cost is derived at display time as
          // totalCashSpentCents / shares so we never round per-share prices
          // into integer cents. Phase 4: `costBasisCents` mirrors
          // totalCashSpentCents here because there's no fee on the
          // creator buy-in, so the fee-inclusive figure equals the
          // fee-exclusive one.
          totalCashSpentCents: CREATOR_INITIAL_BUYIN_CENTS,
          costBasisCents: CREATOR_INITIAL_BUYIN_CENTS,
        },
      });

      // Trade.pricePerShareCents stays in integer cents — it's a historical
      // fill record and consumers only show it via the cents formatter for
      // gross-trade contexts. Per-share precision lives in the Holding +
      // Stock derivations now.
      const buyinPricePerShare = (CREATOR_INITIAL_BUYIN_CENTS + initialShares - 1n) / initialShares;
      await tx.trade.create({
        data: {
          userId: user.id,
          stockId: stock.id,
          type: 'BUY',
          shares: initialShares,
          pricePerShareCents: buyinPricePerShare,
          totalCents: CREATOR_INITIAL_BUYIN_CENTS,
          feeCents: 0n,
        },
      });

      await tx.priceHistory.create({
        data: {
          stockId: stock.id,
          priceCents: buyinPricePerShare,
        },
      });

      // Phase 4: roll the creator buy-in into the per-stock per-hour
      // trending bucket. Without this, a brand-new stock has zero
      // window rows and the trending fallback ranks it dead last (or
      // not at all). Same upsert shape as the trade service uses.
      await tx.stockTradeWindow.upsert({
        where: { stockId_hourBucket: { stockId: stock.id, hourBucket: hourBucket() } },
        create: {
          stockId: stock.id,
          hourBucket: hourBucket(),
          cashFlowCents: CREATOR_INITIAL_BUYIN_CENTS,
          tradeCount: 1,
        },
        update: {
          cashFlowCents: { increment: CREATOR_INITIAL_BUYIN_CENTS },
          tradeCount: { increment: 1 },
        },
      });

      const { newBalanceCents } = await applyBalanceChange(
        {
          userId: user.id,
          amountCents: -CREATOR_INITIAL_BUYIN_CENTS,
          reason: 'TRADE_BUY',
          externalRef: `creator_buyin:${stock.id}`,
          metadata: { stockId: stock.id, shares: initialShares.toString() },
        },
        tx,
      );

      await recordEngagement(user.id, 'first_stock_created', tx);

      return { stock: updatedStock, holding, newBalanceCents };
    },
    { isolationLevel: 'Serializable' },
  );
}
