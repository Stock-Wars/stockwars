import {
  CREATOR_INITIAL_BUYIN_CENTS,
  MAX_STOCKS_PER_MONTH_FREE,
  MAX_STOCKS_PER_MONTH_VIP,
  STOCK_CREATION_COOLDOWN_MS,
  STOCK_CREATION_COST_CENTS,
  TOTAL_SUPPLY,
  VIP_STOCK_DESCRIPTION_MAX_LENGTH,
  isVipStockFontId,
  isVipStockPalette,
  sharesForCash,
} from '@stockwars/config';
import type { Holding, Stock } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { recordEngagement } from '../lib/engagement.js';
import {
  ClanDisbandedError,
  ClanNotFoundError,
  CooldownActiveError,
  InvalidVipBrandingError,
  MonthlyLimitReachedError,
  NotClanMemberError,
  ProfanityRejectedError,
  StockNameTakenError,
  StockNotFoundError,
  TickerTakenError,
  UserBannedError,
  UserNotFoundError,
  VipRequiredError,
} from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { containsProfanity } from '../lib/profanity.js';
import { hourBucket } from '../lib/time-buckets.js';
import { applyBalanceChange } from './balance.js';
import { createSystemReport } from './reports.js';
import { type HardRejectCode, validateStockName } from './stock-name-validation.js';
import { isVip } from './vip.js';

export type CreateStockInput = {
  userId: string;
  ticker: string;
  displayName: string;
  description?: string | null;
  // Phase 7 VIP-only branding. All four are silently dropped when the
  // creator isn't VIP — the route layer should still surface a 403 if
  // a non-VIP client tries to send them, but the service is the
  // backstop. Validated against the curated set in vip-cosmetics.ts.
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
  customGlyphId?: string | null;
  customDescription?: string | null;
  /** Pre-uploaded Vercel Blob URL from the pending-stock-image route.
   *  Validated as a Vercel Blob URL before persisting. */
  customImageUrl?: string | null;
  /**
   * VIP Clans: when set, the new stock is scoped to this clan — only
   * members can see / trade it, and it never appears on global
   * discovery / leaderboards. The caller must be a current member of
   * the named clan. Same creation cost and bonding-curve mechanics as
   * a global stock; only visibility / access differs.
   */
  clanId?: string | null;
  /**
   * Lime checkmark next to the ticker. Defaults true for VIP
   * creators when omitted; non-VIP creators always launch without
   * the checkmark regardless of the input. Lets a VIP launch with
   * the tick OFF when they want a subtler look (matches the toggle
   * on the post-publish branding page).
   */
  isVerified?: boolean;
  /**
   * INTERNAL ONLY — skip the per-creator monthly cap and 10-minute
   * cooldown. Used by admin-seeded bot bootstrap so the 10-bot
   * cast can launch their 2 hook stocks each in a single release
   * pass without hitting the cooldown. Route handlers MUST NOT
   * pass this — the Zod body schema doesn't include it, so a
   * client request can't smuggle it through. Internal callers
   * (bot service, future admin seed scripts) pass `true`
   * explicitly.
   */
  bypassUserLimits?: boolean;
};

// VipRequiredError + InvalidVipBrandingError live in lib/errors.ts —
// they're shared with the cosmetics service. Re-exported below so
// existing imports of these from this module keep working.
export { InvalidVipBrandingError, VipRequiredError };

export type CreateStockResult = {
  stock: Stock;
  holding: Holding;
  newBalanceCents: bigint;
  /**
   * Phase 6: when set, the NER soft-flag fired and we filed an
   * auto-Report. The route layer can use this to surface a quiet
   * "we're double-checking that name" toast — the stock exists, the
   * trade still went through, and an admin will review the name
   * within 24h. Null when the name passed clean.
   */
  autoFlaggedReport: { reportId: string; matched: string } | null;
};

/**
 * Phase 6: surfaces the new validation pipeline's hard-reject codes to
 * the route layer. Pre-existing ProfanityRejectedError still gets
 * thrown for the profanity case (route handlers map it to 400 already);
 * the other codes get a separate error so the route can render a
 * specific message per rule.
 */
export class StockNameRejectedError extends Error {
  readonly code = 'STOCK_NAME_REJECTED';
  constructor(
    readonly rule: HardRejectCode,
    readonly field: 'ticker' | 'displayName',
    readonly detail?: string,
  ) {
    super(`Stock name rejected: ${rule} (${field})`);
  }
}

/**
 * Calendar-month boundary in UTC. The stock-creation cap is a CALENDAR
 * window — a user who created 10 stocks on the 31st can create another
 * 10 on the 1st of the next month (after cooldown). Chosen over a
 * rolling 30-day window because:
 *  - matches the mental model of "your monthly allowance," same as
 *    subscription billing
 *  - communicable in one phrase ("resets each month") with no math
 *  - makes the reset moment predictable so the UI can show
 *    "next reset: <date>" without per-user calculation
 *
 * Both VIP and free use this same boundary (only the cap value differs:
 * 30 vs 10). Don't introduce a tier-specific window — the consistency
 * is part of why "month" reads cleanly in the UI.
 */
function startOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/**
 * Monthly stock-creation usage for a user. Returns the live count of
 * stocks they've created since the start of the current UTC month and
 * the cap that applies to their tier (10 free, 30 VIP). Used by /api/me
 * and the public profile endpoint to render the usage bar — the same
 * count + cap that `createStock` enforces above.
 */
export async function getMonthlyStockUsage(
  userId: string,
  isVipUser: boolean,
): Promise<{ used: number; limit: number; resetAt: string }> {
  const limit = isVipUser ? MAX_STOCKS_PER_MONTH_VIP : MAX_STOCKS_PER_MONTH_FREE;
  const monthStart = startOfMonth(new Date());
  const used = await prisma.stock.count({
    where: { creatorId: userId, createdAt: { gte: monthStart } },
  });
  const nextMonth = new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 1),
  );
  return { used, limit, resetAt: nextMonth.toISOString() };
}

/**
 * Atomic stock-creation. Charges the burn fee, opens the stock, applies the
 * creator buy-in, and records engagement — all inside a single Prisma
 * `$transaction` so a partial failure can never leave the user a stock with
 * no buy-in (or vice versa). Per-trade balance mutations route through
 * `applyBalanceChange()` for audit logging and idempotency.
 *
 * Phase 7: VIP creators get a 30/month cap (vs. 10 free), the lime
 * `isVerified` checkmark on the resulting stock, and access to the
 * curated custom-branding fields (color pair + glyph + description).
 * Non-VIP clients sending VIP-only fields get a 403 (route layer maps
 * VipRequiredError) — the service refuses to silently drop them so
 * abuse attempts are surfaced.
 */
export async function createStock(input: CreateStockInput): Promise<CreateStockResult> {
  const tickerUpper = input.ticker.toUpperCase().trim();
  const displayName = input.displayName.trim();
  const description = input.description?.trim() || null;
  const wantsVipBranding =
    Boolean(input.customColorPrimary) ||
    Boolean(input.customColorAccent) ||
    Boolean(input.customGlyphId) ||
    Boolean(input.customDescription);

  // Phase 6: centralized validation pipeline (profanity + reserved
  // tickers + length + format + NER soft-flag). Hard-rejects throw
  // before we touch the DB; the soft-flag verdict triggers a
  // SYSTEM-attributed ModerationReport AFTER the stock is created so
  // the admin queue surfaces the row for human review (24h SLA).
  const verdict = validateStockName({ ticker: tickerUpper, displayName });
  if (verdict.kind === 'hard_reject') {
    if (verdict.code === 'PROFANITY_DETECTED') {
      // Preserve the existing ProfanityRejectedError thrown shape so
      // the route handler keeps its 400 mapping unchanged.
      throw new ProfanityRejectedError(verdict.field);
    }
    throw new StockNameRejectedError(verdict.code, verdict.field, verdict.detail);
  }
  // Description still uses the simple denylist — names + tickers go
  // through the full pipeline because they're the public-facing
  // identity, but the optional description is auxiliary text.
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

  // Phase 7 VIP gate. Pre-flight read-only — branding validation runs
  // against the curated palette here so a non-VIP request fails before
  // we touch the DB at all. Re-checked inside the transaction
  // (isVipTx) to close the "VIP lapsed mid-flight" race for the cap
  // and isVerified.
  const isVipUser = await isVip(user.id);
  if (wantsVipBranding && !isVipUser) {
    throw new VipRequiredError('custom_stock_branding');
  }

  // VIP Clans: scoped stocks require active VIP and clan membership.
  // We resolve the membership pre-flight; the create transaction
  // doesn't need to re-verify because the unique constraint on
  // ClanMember.userId means the user can't be in a different clan
  // by the time the transaction commits without first leaving (which
  // is itself a write the create txn would race against, blocking
  // both — fine).
  if (input.clanId) {
    if (!isVipUser) throw new VipRequiredError('clans');
    const clan = await prisma.clan.findUnique({ where: { id: input.clanId } });
    if (!clan) throw new ClanNotFoundError(input.clanId);
    if (clan.disbandedAt) throw new ClanDisbandedError(clan.id);
    const member = await prisma.clanMember.findUnique({ where: { userId: user.id } });
    if (!member || member.clanId !== clan.id) {
      throw new NotClanMemberError(clan.id, user.id);
    }
  }
  if (input.customColorPrimary || input.customColorAccent) {
    if (
      !input.customColorPrimary ||
      !input.customColorAccent ||
      !isVipStockPalette(input.customColorPrimary, input.customColorAccent)
    ) {
      throw new InvalidVipBrandingError('color_palette');
    }
  }
  if (input.customGlyphId && !isVipStockFontId(input.customGlyphId)) {
    throw new InvalidVipBrandingError('glyph');
  }
  if (
    input.customDescription &&
    input.customDescription.length > VIP_STOCK_DESCRIPTION_MAX_LENGTH
  ) {
    throw new InvalidVipBrandingError('description_length');
  }

  // Phase 7: cap check via Stock.count. The User table has
  // `stockCreationsThisMonth` + `stockCreationsResetAt` fields for a
  // future denorm cache, but writing to them inside this transaction
  // overlapped predicate-read sets with applyBalanceChange's
  // cashBalance updates and tripped Postgres SERIALIZABLE conflicts.
  // Counting Stock rows is bounded by the cap (10 free, 30 VIP) and
  // hits the (creatorId, createdAt) index — fine for the hot path.
  //
  // Both this cap and the 10-minute cooldown below are skipped when
  // `bypassUserLimits` is set — that flag is internal-only (admin
  // bot seed path) and can't be reached from the route handler.
  if (!input.bypassUserLimits) {
    const monthlyLimit = isVipUser ? MAX_STOCKS_PER_MONTH_VIP : MAX_STOCKS_PER_MONTH_FREE;
    const monthlyCount = await prisma.stock.count({
      where: { creatorId: user.id, createdAt: { gte: monthStart } },
    });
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
  }

  // Ticker uniqueness has a unique index in Postgres — we still pre-check
  // for a friendlier error than the raw P2002 throw.
  const existing = await prisma.stock.findUnique({ where: { ticker: tickerUpper } });
  if (existing) throw new TickerTakenError(tickerUpper);

  // Display-name uniqueness is service-layer only (no DB unique index that
  // would survive case-variant collisions without a generated column).
  // Excludes force-deleted stocks so an admin removing a stock frees up
  // the name for reuse, matching the ticker rename pattern.
  const dupName = await prisma.stock.findFirst({
    where: {
      displayName: { equals: displayName, mode: 'insensitive' },
      forceDeletedAt: null,
    },
    select: { id: true },
  });
  if (dupName) throw new StockNameTakenError(displayName);

  const result = await prisma.$transaction(
    async (tx) => {
      // Re-check uniqueness inside the transaction to close the race window.
      const dup = await tx.stock.findUnique({ where: { ticker: tickerUpper } });
      if (dup) throw new TickerTakenError(tickerUpper);

      // Re-use the pre-flight VIP check — adding another Subscription
      // read inside this Serializable transaction inflates the
      // predicate-lock footprint and triggers conflicts with
      // applyBalanceChange's cashBalance updates. The window between
      // preflight and transaction commit is short; a VIP-lapse during
      // that window producing a stock with isVerified=true is
      // acceptable (the lapse webhook fires AFTER period end, by
      // which point the stock has long been created — they paid for
      // VIP through the time of creation).
      const stillVip = isVipUser;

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
          // Phase 7: VIP-only fields. Verified persists across creator
          // VIP lapses (intentional — the stock shouldn't be punished
          // for the creator's payment lapse). The input flag lets a
          // VIP launch with the tick OFF for a subtler look; if
          // omitted, default ON for VIPs.
          isVerified: stillVip && (input.isVerified ?? true),
          customColorPrimary: stillVip ? (input.customColorPrimary ?? null) : null,
          customColorAccent: stillVip ? (input.customColorAccent ?? null) : null,
          customGlyphId: stillVip ? (input.customGlyphId ?? null) : null,
          customDescription: stillVip ? (input.customDescription ?? null) : null,
          // Image URL was uploaded ahead of time via the pending route;
          // we just persist what the client sends. Non-VIP creators
          // get null (the upload route would have refused them anyway,
          // but this is the in-band guarantee).
          customImageUrl: stillVip ? (input.customImageUrl ?? null) : null,
          // VIP Clans: scoping is enforced by the membership pre-check
          // above. Non-clan stocks pass `clanId = null` and stay on
          // the global market.
          clanId: stillVip ? (input.clanId ?? null) : null,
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
      // The marginal price of a brand-new stock is so low that $500
      // buys tens of thousands of shares — bounded by the curve's
      // total-supply asymptote, never reaches it.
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

      // Phase 6: NER soft-flag → file an auto-Report inside the same
      // transaction so the queue row commits with the stock or rolls
      // back together. The reporter is the system user (seeded in the
      // Phase 6 migration); the admin queue surfaces it as
      // REAL_PERSON_NONFAMOUS for human review (24h SLA).
      let autoFlaggedReport: { reportId: string; matched: string } | null = null;
      if (verdict.kind === 'soft_flag') {
        const report = await createSystemReport(
          {
            targetType: 'STOCK',
            targetId: stock.id,
            reason: 'REAL_PERSON_NONFAMOUS',
            detail: `Auto-flagged by NER: matched "${verdict.matched}"`,
          },
          tx,
        );
        autoFlaggedReport = { reportId: report.id, matched: verdict.matched };
      }

      return { stock: updatedStock, holding, newBalanceCents, autoFlaggedReport };
    },
    { isolationLevel: 'Serializable' },
  );

  trackEvent({
    userId: input.userId,
    event: 'stock_created',
    properties: {
      stock_id: result.stock.id,
      ticker: result.stock.ticker,
      name_length: displayName.length,
      had_ner_flag: result.autoFlaggedReport !== null,
    },
  });
  return result;
}

export type UpdateStockBrandingInput = {
  userId: string;
  stockId: string;
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
  customGlyphId?: string | null;
  customDescription?: string | null;
  /** Toggle the lime checkmark on/off. Only writable while VIP — same
   *  gate as the rest of the branding fields. */
  isVerified?: boolean;
};

/**
 * Phase 7: VIP-only post-create branding edit. Validates the same
 * curated palette as create. Setting any field to `null` clears it
 * (so a VIP can revert to the default tile). Caller must be the
 * stock's creator. VIP requirement is enforced even on clears —
 * non-VIP users can't touch the fields at all.
 */
export async function updateStockBranding(input: UpdateStockBrandingInput): Promise<Stock> {
  const stock = await prisma.stock.findUnique({ where: { id: input.stockId } });
  if (!stock) throw new StockNotFoundError(input.stockId);
  if (stock.creatorId !== input.userId) {
    throw new VipRequiredError('not_stock_creator');
  }
  const isVipUser = await isVip(input.userId);
  if (!isVipUser) throw new VipRequiredError('custom_stock_branding');

  if (input.customColorPrimary || input.customColorAccent) {
    if (
      !input.customColorPrimary ||
      !input.customColorAccent ||
      !isVipStockPalette(input.customColorPrimary, input.customColorAccent)
    ) {
      throw new InvalidVipBrandingError('color_palette');
    }
  }
  if (input.customGlyphId && !isVipStockFontId(input.customGlyphId)) {
    throw new InvalidVipBrandingError('glyph');
  }
  if (
    input.customDescription &&
    input.customDescription.length > VIP_STOCK_DESCRIPTION_MAX_LENGTH
  ) {
    throw new InvalidVipBrandingError('description_length');
  }

  return prisma.stock.update({
    where: { id: input.stockId },
    data: {
      customColorPrimary: input.customColorPrimary ?? null,
      customColorAccent: input.customColorAccent ?? null,
      customGlyphId: input.customGlyphId ?? null,
      customDescription: input.customDescription ?? null,
      // `isVerified` is updateOnly when explicitly provided — omitting
      // it leaves the existing value alone (so flipping a color
      // doesn't accidentally reset the checkmark).
      ...(input.isVerified !== undefined ? { isVerified: input.isVerified } : {}),
    },
  });
}
