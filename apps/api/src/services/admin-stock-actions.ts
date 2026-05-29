import { cashForShares } from '@stockwars/config';
import type { Prisma } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { StockNotFoundError, TickerTakenError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import { broadcastNotificationNew } from '../sockets/broadcast.js';
import { applyBalanceChange } from './balance.js';
import {
  type PendingNotification,
  notifyBalanceAdjusted,
  notifyStockForceDeleted,
  notifyStockForceRenamed,
} from './notifications.js';
import { checkHardRules } from './stock-name-validation.js';

export class StockAlreadyForceDeletedError extends Error {
  readonly code = 'STOCK_ALREADY_FORCE_DELETED';
  constructor(readonly stockId: string) {
    super(`Stock already force-deleted: ${stockId}`);
  }
}

const REASON_MAX = 500;

export type ForceRenameInput = {
  stockId: string;
  adminId: string;
  newTicker: string;
  newName: string;
  reason: string;
};

/**
 * Phase 6: rename a stock without consent (e.g. someone created
 * "Reasonable Name" then changed the rules later — actually came up
 * once already in alpha). We preserve the FIRST original target so
 * audit trail can prove what the offending name was, then overwrite.
 *
 * Atomic — the unique-ticker race is closed inside the transaction.
 */
export async function forceRenameStock(input: ForceRenameInput) {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) {
    throw new Error(`Force-rename reason must be 1-${REASON_MAX} chars`);
  }
  const newTicker = input.newTicker.toUpperCase().trim();
  const newName = input.newName.trim();

  // Run the same hard rules a regular createStock would use — admins
  // shouldn't be able to use force-rename to install a slur or a
  // reserved ticker. (NER soft-flag is skipped on purpose: a real-name
  // rename done by an admin is presumed intentional.)
  const hard = checkHardRules({ ticker: newTicker, displayName: newName });
  if (hard) {
    throw new InvalidForceRenameError(hard.code, hard.field);
  }

  // Look up the admin's username outside the tx so the notification
  // preview can attribute the action.
  const adminUsername = await prisma.user
    .findUnique({
      where: { id: input.adminId },
      select: { username: true },
    })
    .then((u) => u?.username ?? null);

  const { result, pendingNotifications } = await prisma.$transaction(async (tx) => {
    const stock = await tx.stock.findUnique({ where: { id: input.stockId } });
    if (!stock) throw new StockNotFoundError(input.stockId);
    if (stock.forceDeletedAt) {
      throw new StockAlreadyForceDeletedError(stock.id);
    }
    // Re-check uniqueness inside the txn to close the race window.
    if (newTicker !== stock.ticker) {
      const dup = await tx.stock.findUnique({ where: { ticker: newTicker } });
      if (dup) throw new TickerTakenError(newTicker);
    }
    const oldTicker = stock.ticker;
    const oldName = stock.displayName;
    const updated = await tx.stock.update({
      where: { id: stock.id },
      data: {
        ticker: newTicker,
        displayName: newName,
        forceRenamedAt: new Date(),
        // Only set originalTicker / originalName the FIRST time we
        // force-rename; preserves the original audit value across
        // multiple admin renames.
        originalTicker: stock.originalTicker ?? stock.ticker,
        originalName: stock.originalName ?? stock.displayName,
      },
    });
    await tx.modLog.create({
      data: {
        adminId: input.adminId,
        action: 'force_rename_stock',
        targetId: stock.id,
        reason: `${oldTicker}/"${oldName}" → ${newTicker}/"${newName}": ${reason}`,
      },
    });

    // Notify creator + every CURRENT holder (the position they hold
    // is the same row but renders under a new identity now). Dedup
    // creator from holder set so they don't get two rows when they
    // also hold their own stock.
    const holders = await tx.holding.findMany({
      where: { stockId: stock.id, shares: { gt: 0n } },
      select: { userId: true },
    });
    const recipientIds = new Set<string>([stock.creatorId, ...holders.map((h) => h.userId)]);
    const pendingNotifications: PendingNotification[] = [];
    for (const recipientUserId of recipientIds) {
      const pending = await notifyStockForceRenamed(tx, {
        recipientUserId,
        oldTicker,
        oldName,
        newTicker,
        newName,
        reason,
        stockId: stock.id,
        adminUsername,
      });
      pendingNotifications.push(...pending);
    }

    return { result: updated, pendingNotifications };
  });

  // Broadcast post-commit so a separate read connection never sees a
  // bell row pointing at a not-yet-visible rename.
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  return result;
}

export class InvalidForceRenameError extends Error {
  readonly code = 'INVALID_FORCE_RENAME';
  constructor(
    readonly rule: string,
    readonly field: 'ticker' | 'displayName',
  ) {
    super(`Force-rename rejected by ${rule} (${field})`);
  }
}

export type ForceDeleteInput = {
  stockId: string;
  adminId: string;
  reason: string;
  /**
   * When true, every holding is converted to cash at the current curve
   * price and credited to the holder via the standard balance service.
   * Default true — pulling the rug from holders without compensation
   * would punish bystanders.
   */
  settleHolders: boolean;
  /**
   * When true, refund the creator's $1,000 stock-creation fee. Default
   * false — the fee is the punishment surface for the offending stock,
   * and admins want intent-driven control over whether to give it
   * back.
   */
  refundCreator: boolean;
};

export type ForceDeleteResult = {
  stockId: string;
  holdersRefunded: number;
  totalRefundedCents: bigint;
  creatorRefundedCents: bigint;
};

/**
 * Phase 6: pull a stock from public surfaces. Soft-delete (sets
 * forceDeletedAt). Settle holders by inserting FORCE_LIQUIDATION
 * Trade rows; these are filtered out of user-facing P&L queries but
 * surface in admin/audit views. Comments/reactions stay in place
 * (they're orphans against the stock once it's hidden, but the admin
 * tools can still see them via the modlog target id).
 *
 * Phase 6 follow-up: each settled holder + the creator (when refunded)
 * gets a STOCK_FORCE_DELETED notification. Notifications are inserted
 * inside the same tx as the settlement so the bell row commits with
 * the cash; the broadcasts fire after commit so a separate read
 * connection never sees a notification pointing at a not-yet-visible
 * row.
 */
export async function forceDeleteStock(input: ForceDeleteInput): Promise<ForceDeleteResult> {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) {
    throw new Error(`Force-delete reason must be 1-${REASON_MAX} chars`);
  }

  // Resolve the admin's username outside the tx so the notification
  // preview can attribute the action without a join inside the
  // settlement loop. Best-effort — null is fine, the preview just
  // says "a moderator" implicitly.
  const adminUsername = await prisma.user
    .findUnique({
      where: { id: input.adminId },
      select: { username: true },
    })
    .then((u) => u?.username ?? null);

  const { result, pendingNotifications } = await prisma.$transaction(async (tx) => {
    const stock = await tx.stock.findUnique({ where: { id: input.stockId } });
    if (!stock) throw new StockNotFoundError(input.stockId);
    if (stock.forceDeletedAt) {
      throw new StockAlreadyForceDeletedError(stock.id);
    }

    let holdersRefunded = 0;
    let totalRefundedCents = 0n;
    let creatorRefundedCents = 0n;
    const pendingNotifications: PendingNotification[] = [];

    if (input.settleHolders) {
      const holdings = await tx.holding.findMany({
        where: { stockId: stock.id },
        select: { id: true, userId: true, shares: true },
      });
      // Replay the curve as we settle each holder. cashForShares is
      // pure — feed it the running cashIn/sharesOut so the last holder
      // gets the same fill the first holder would on a same-block sell.
      let runCashIn = stock.cashIn;
      let runSharesOut = stock.sharesOut;
      for (const h of holdings) {
        if (h.shares <= 0n) continue;
        const grossCents = cashForShares(runCashIn, runSharesOut, h.shares);
        if (grossCents <= 0n) continue;
        // Settlement Trade row. type=FORCE_LIQUIDATION so user-facing
        // queries (P&L, win-share, leaderboards) exclude it; admin
        // queries include it. No fee on a force-liquidation — this
        // isn't the user's choice.
        await tx.trade.create({
          data: {
            userId: h.userId,
            stockId: stock.id,
            type: 'FORCE_LIQUIDATION',
            shares: h.shares,
            pricePerShareCents: (grossCents + h.shares - 1n) / h.shares,
            totalCents: grossCents,
            feeCents: 0n,
          },
        });
        await applyBalanceChange(
          {
            userId: h.userId,
            amountCents: grossCents,
            reason: 'REFUND',
            externalRef: `force_delete_settlement:${stock.id}:${h.userId}`,
            metadata: {
              stockId: stock.id,
              ticker: stock.ticker,
              shares: h.shares.toString(),
            },
          },
          tx,
        );
        await tx.holding.delete({ where: { id: h.id } });
        // Per-holder bell row. Self-notify is fine here — the recipient
        // didn't choose this and deserves the explicit signal regardless
        // of who triggered it (admin could be anyone, including the
        // creator if they later get admin rights).
        const holderPending = await notifyStockForceDeleted(tx, {
          recipientUserId: h.userId,
          role: 'holder',
          refundCents: grossCents,
          stockId: stock.id,
          stockTicker: stock.ticker,
          stockDisplayName: stock.displayName,
          adminUsername,
        });
        pendingNotifications.push(...holderPending);
        runCashIn -= grossCents;
        runSharesOut -= h.shares;
        if (runCashIn < 0n) runCashIn = 0n;
        if (runSharesOut < 0n) runSharesOut = 0n;
        totalRefundedCents += grossCents;
        holdersRefunded += 1;
      }
    }

    if (input.refundCreator) {
      // STOCK_CREATION_COST_CENTS is $1,000 — see config. Hardcode the
      // value here would be brittle, but importing it pulls config in
      // unnecessarily for this rare path; instead we read the matching
      // ledger row to find the actual fee that was charged. Idempotent
      // via externalRef on the credit.
      const feeRow = await tx.transaction.findFirst({
        where: {
          userId: stock.creatorId,
          reason: 'STOCK_CREATION_FEE',
          externalRef: `stock_creation:${stock.id}`,
        },
        select: { amountCents: true },
      });
      if (feeRow && feeRow.amountCents < 0n) {
        const refund = -feeRow.amountCents;
        await applyBalanceChange(
          {
            userId: stock.creatorId,
            amountCents: refund,
            reason: 'REFUND',
            externalRef: `force_delete_creator_refund:${stock.id}`,
            metadata: { stockId: stock.id, ticker: stock.ticker },
          },
          tx,
        );
        creatorRefundedCents = refund;
        // Creator gets ONE bell row covering the fee refund. They also
        // get a second one as a holder if they still hold shares
        // (settlement loop above) — that's intentional, the events are
        // distinct and a single row would conflate them.
        const creatorPending = await notifyStockForceDeleted(tx, {
          recipientUserId: stock.creatorId,
          role: 'creator',
          refundCents: refund,
          stockId: stock.id,
          stockTicker: stock.ticker,
          stockDisplayName: stock.displayName,
          adminUsername,
        });
        pendingNotifications.push(...creatorPending);
      }
    }

    // Rename the ticker to a sentinel so the original is freed up for
    // anyone to recreate. `Stock.ticker` has a unique index — without
    // this rename, a user trying to recreate $TICKER after we
    // force-delete it would hit "ticker already taken" and have no
    // recourse. The original ticker / display name are preserved on
    // `originalTicker` / `originalName` (set during force-delete OR
    // pre-existing from a force-rename) so the audit trail is intact.
    const releasedTicker = `_DEL_${stock.id}`.slice(0, 191);
    await tx.stock.update({
      where: { id: stock.id },
      data: {
        ticker: releasedTicker,
        forceDeletedAt: new Date(),
        // Status flips to REMOVED so the existing tradable-status guard
        // (`status in ['ACTIVE','LISTED']`) blocks any in-flight trade
        // attempts even before the force-delete filter is applied.
        status: 'REMOVED',
        // Preserve the first-original target if not already set (a
        // prior force-rename would have set this; force-delete after
        // a rename keeps the FIRST original).
        originalTicker: stock.originalTicker ?? stock.ticker,
        originalName: stock.originalName ?? stock.displayName,
      },
    });
    await tx.modLog.create({
      data: {
        adminId: input.adminId,
        action: 'force_delete_stock',
        targetId: stock.id,
        reason: `${stock.ticker} settle=${input.settleHolders} refundCreator=${input.refundCreator}: ${reason}`,
      },
    });

    return {
      result: {
        stockId: stock.id,
        holdersRefunded,
        totalRefundedCents,
        creatorRefundedCents,
      },
      pendingNotifications,
    };
  });

  // Broadcast bell rows AFTER the tx commits — same pattern the trade
  // service uses. A separate read connection picking up the broadcast
  // mid-tx would see "notification points at row I can't see yet".
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }

  // Server-side product analytics. distinct_id is the admin — this is
  // an admin action, attributed to the actor who performed it. The
  // affected stock id + holders count are properties (not PII).
  trackEvent({
    userId: input.adminId,
    event: 'stock_force_deleted',
    properties: {
      stock_id: result.stockId,
      reason_category: 'admin_force_delete',
      holders_settled: result.holdersRefunded,
      total_refunded_cents: result.totalRefundedCents,
      creator_refunded_cents: result.creatorRefundedCents,
    },
  });
  if (result.holdersRefunded > 0) {
    trackEvent({
      userId: input.adminId,
      event: 'force_liquidation',
      properties: {
        stock_id: result.stockId,
        holders_settled: result.holdersRefunded,
        total_refunded_cents: result.totalRefundedCents,
      },
    });
  }
  return result;
}

/**
 * Admin balance adjustment. Used for refunds, gifts, mistake-fixes,
 * abuse remediation. Atomic via the standard balance service so the
 * Transaction audit row gets written automatically. ModLog row gives
 * the admin attribution that Transaction alone doesn't carry.
 *
 * Also fires a `BALANCE_ADJUSTED` bell row to the recipient so they
 * see why their cash moved — without this, the user just sees their
 * balance jump and has to dig through the Transaction log to find
 * out why. The notification is created in a separate transaction
 * after the balance + modlog land (same two-phase tradeoff documented
 * below) and broadcast via socket from the route layer using the
 * returned `pendingNotifications`.
 */
export type AdjustBalanceInput = {
  targetUserId: string;
  adminId: string;
  /** Username of the admin acting — used to attribute the bell row. */
  adminUsername: string | null;
  amountCents: bigint;
  reason: string;
};

export async function adjustBalance(input: AdjustBalanceInput): Promise<{
  newBalanceCents: bigint;
  pendingNotifications: PendingNotification[];
}> {
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > REASON_MAX) {
    throw new Error(`Adjust-balance reason must be 1-${REASON_MAX} chars`);
  }
  // Two-phase: balance change THEN mod log + notification. The first
  // phase is the only authoritative state mutation — if the trailing
  // audit phase fails (rare, but possible: enum migration drift, db
  // hiccup, etc.), the user's balance has already moved and we MUST
  // NOT throw, otherwise the admin retries and double-adjusts (the
  // `externalRef` includes Date.now() so retries aren't idempotent).
  //
  // applyBalanceChange writes a `Transaction` row with reason
  // ADMIN_ADJUSTMENT in its own atomic txn, so even if the trailing
  // phase fails the balance change is fully audited via that row;
  // we just lose the modlog admin attribution + the recipient bell
  // row. Both are recoverable manually if needed.
  const result = await applyBalanceChange({
    userId: input.targetUserId,
    amountCents: input.amountCents,
    reason: 'ADMIN_ADJUSTMENT',
    externalRef: `admin_adjust:${input.adminId}:${Date.now()}:${input.targetUserId}`,
    metadata: { adminId: input.adminId, reason },
  });
  // Mod log + recipient notification share a single trailing
  // transaction so they either both land or both don't (no orphan
  // bell row pointing at a non-existent modlog entry). Errors here
  // are logged + swallowed: see comment above on why throwing would
  // be worse than missing one bell row.
  let pendingNotifications: PendingNotification[] = [];
  try {
    pendingNotifications = await prisma.$transaction(async (tx) => {
      await tx.modLog.create({
        data: {
          adminId: input.adminId,
          action: 'adjust_balance',
          targetId: input.targetUserId,
          reason: `${input.amountCents.toString()} cents: ${reason}`,
        },
      });
      return notifyBalanceAdjusted(tx, {
        recipientUserId: input.targetUserId,
        amountCents: input.amountCents,
        reason,
        adminUsername: input.adminUsername,
      });
    });
  } catch (err) {
    console.error('[adjustBalance] post-balance audit/notification write failed', {
      adminId: input.adminId,
      targetUserId: input.targetUserId,
      amountCents: input.amountCents.toString(),
      err,
    });
  }
  return { newBalanceCents: result.newBalanceCents, pendingNotifications };
}

export type AdminStockActionDeps = Prisma.TransactionClient | typeof prisma;
