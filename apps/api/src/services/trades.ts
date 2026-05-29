import {
  LISTING_THRESHOLD_CENTS,
  MIN_TRADE_CENTS,
  REFERRAL_REWARD_CENTS,
  TRADING_FEE_PCT,
  VIP_TRADING_FEE_PCT,
  cashForBuyShares,
  cashForShares,
  priceCents,
  sharesForCash,
} from '@stockwars/config';
import type { Holding, Prisma, PrismaClient, Stock } from '@stockwars/db';
import { trackEvent } from '../lib/analytics.js';
import { generateUniqueReferralCode } from '../lib/codes.js';
import { recordEngagement } from '../lib/engagement.js';
import {
  InsufficientHoldingError,
  InsufficientSellableValueError,
  MinTradeError,
  NotClanMemberError,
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
import {
  bumpPeakNetWorth,
  checkAndAwardPersistentTiers,
  couldChallengeMythic,
  recomputeMythic,
} from './badges.js';
import { applyBalanceChange } from './balance.js';
import { invalidateDiscoveryCache } from './discovery.js';
import {
  type PendingNotification,
  notifyReferralPayout,
  notifyTradeOnYourStock,
} from './notifications.js';
import { isVip } from './vip.js';

/**
 * Side-effect work that runs AFTER the trade transaction commits but
 * before nothing — i.e. the trader's HTTP response doesn't need to
 * wait on it. Badges, the socket broadcast (which itself does an
 * extra `load24hBaseline` DB read), and analytics all belong here.
 *
 * We track in-flight promises in a module-level set so callers (most
 * importantly the test suite, where `beforeEach` cleanup races with
 * background badge writes against the same User rows) can await
 * `flushPendingTradeSideEffects()` before tearing down state.
 *
 * Errors are swallowed: the trade already committed, so a hiccup in
 * a notification or badge write is recoverable on the next trade.
 */
const pendingTradeSideEffects = new Set<Promise<unknown>>();

/**
 * Phase 1 perf investigation: lightweight per-trade timer. Buckets are accreted
 * across both buy and sell paths so every named segment that the spec asked
 * for (auth/read/calc/tx/writes/socket) gets a row in the log line. The
 * timer is local to one trade execution; emit happens once at the end via
 * `console.log('[trade-perf]', ...)` so the surrounding Fastify pino logger
 * doesn't have to be threaded through services that don't otherwise know
 * about req. Errors thrown mid-flight short-circuit before the emit — the
 * client sees an error and the partial timing has no analytical value.
 */
type TradeTimerSnapshot = Record<string, number>;
type TradeTimer = {
  timed<T>(name: string, fn: () => Promise<T>): Promise<T>;
  mark(name: string, ms: number): void;
  snapshot(): TradeTimerSnapshot;
};

function createTradeTimer(): TradeTimer {
  const buckets = new Map<string, number>();
  return {
    async timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
      const t0 = performance.now();
      try {
        return await fn();
      } finally {
        buckets.set(name, (buckets.get(name) ?? 0) + (performance.now() - t0));
      }
    },
    mark(name: string, ms: number) {
      buckets.set(name, (buckets.get(name) ?? 0) + ms);
    },
    snapshot() {
      const out: TradeTimerSnapshot = {};
      for (const [k, v] of buckets) out[k] = Math.round(v * 100) / 100;
      return out;
    },
  };
}

function emitTradePerf(
  side: 'BUY' | 'SELL',
  tradeId: string,
  timer: TradeTimer,
  totalMs: number,
): void {
  // Console rather than the Fastify logger because the service doesn't carry
  // a logger handle. The route's [handler-perf] line is the pino-formatted
  // counterpart — pair the two on timestamp + tradeId during analysis.
  // eslint-disable-next-line no-console
  console.log(
    '[trade-perf]',
    JSON.stringify({
      tradeId,
      side,
      totalMs: Math.round(totalMs * 100) / 100,
      ...timer.snapshot(),
    }),
  );
}

function deferPostTrade(work: () => Promise<unknown>): void {
  const p = work().catch(() => {
    /* trade already committed — side effects are best-effort */
  });
  pendingTradeSideEffects.add(p);
  p.finally(() => pendingTradeSideEffects.delete(p));
}

/**
 * Per-user serialized badge work. Phase 1 perf-findings (finding #1)
 * established that `applyPostTradeBadges` was awaited synchronously
 * before sending the trade response — accounting for ~45% of the
 * server-side trade latency (700–880ms of every trade).
 *
 * The original comment on the awaited call explained the constraint:
 * deferring blindly with `setImmediate` lets the NEXT trade's
 * `applyBalanceChange` race with the prior trade's badge `User` row
 * UPDATE under SERIALIZABLE isolation, and Prisma doesn't auto-retry
 * the resulting SSI conflict — the second trade would just fail.
 *
 * The constraint is real, but the awaited fix was too coarse: it
 * blocked the trader's HTTP response on work that has no user-visible
 * urgency. We can keep the safety property and drop the latency by
 * serializing the badge work PER USER only. Trades by different users
 * don't conflict on the same User row, so they can proceed in
 * parallel; back-to-back trades by the same user queue their badge
 * passes via a chained promise so the next trade's transaction never
 * overlaps the prior trade's badge UPDATE.
 *
 * Entries are removed once the work settles, so the map stays bounded
 * by "users currently mid-badge-tick" (a small number even at peak).
 */
const userBadgeWorkQueues = new Map<string, Promise<void>>();

function scheduleBadgeWork(userId: string): void {
  const prior = userBadgeWorkQueues.get(userId) ?? Promise.resolve();
  const next = prior
    .then(() => applyPostTradeBadges(userId))
    .catch(() => {
      /* logged-and-swallowed — trade already committed, missed badge
       award is recoverable on the next trade. */
    });
  userBadgeWorkQueues.set(userId, next);
  // Track in the same set the test harness flushes, so
  // `flushPendingTradeSideEffects()` continues to drain badge work
  // before tests tear down the User row.
  pendingTradeSideEffects.add(next);
  next.finally(() => {
    pendingTradeSideEffects.delete(next);
    // Only clear the map entry if it still points at THIS chain — a
    // newer trade may have already chained another link on top while
    // this one was settling.
    if (userBadgeWorkQueues.get(userId) === next) {
      userBadgeWorkQueues.delete(userId);
    }
  });
}

/**
 * Drain any in-flight badge work for this user BEFORE the next trade
 * opens its transaction. Badges UPDATE the same User row that the
 * trade transaction's `applyBalanceChange` touches; if the badge
 * UPDATE is still running when the next trade tries to debit/credit,
 * SERIALIZABLE catches the overlap and aborts the trade.
 *
 * Awaiting here moves the latency cost off the prior trade's response
 * (which is what the user sees) and onto the NEXT same-user trade.
 * In the typical interactive flow the badge work has already settled
 * by the time the user submits their next trade; this await is a
 * no-op. In the rare burst case (tests, rage-clicks, scripted
 * trading), we degrade gracefully to roughly the old latency profile.
 */
async function awaitPendingBadgeWork(userId: string): Promise<void> {
  const pending = userBadgeWorkQueues.get(userId);
  if (pending) await pending;
}

export async function flushPendingTradeSideEffects(): Promise<void> {
  if (pendingTradeSideEffects.size === 0) return;
  await Promise.allSettled([...pendingTradeSideEffects]);
}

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
 * for `winShareEligible` to flip to true. Tuned together: a $5,000
 * absolute floor keeps the noise out, and the 25% return floor stops
 * "rounding-error ratio" wins on huge positions from triggering the
 * modal.
 *
 * The denominator is the FULL position's cost basis at the moment
 * of the sell — NOT the sold-portion's cost basis. Earlier we used
 * the sold portion, which made the ratio meaningless on AMM stocks:
 * a user could buy $1M (pumping the curve), sell a tiny slice at
 * the marginal post-pump price, and the sold-portion basis would
 * be small enough that any realized P&L looked like a 100×+
 * "win." Comparing against the FULL basis makes the threshold
 * mean what it should — "this sell recovered ≥25% of what you've
 * put into this stock." A user who bought $1M and sold $30K back
 * is at ~3% recovered and won't see the celebration; a user who
 * bought $1K, watched the stock 100×, and sold half is at 5,000%
 * recovered and will.
 */
const TRADE_WIN_MIN_PROFIT_CENTS = 500_000n; // $5,000
const TRADE_WIN_MIN_RETURN_PCT = 25n; // basis points: 25%

function isWinShareEligible(realizedCents: bigint, fullCostBasisCents: bigint): boolean {
  if (realizedCents < TRADE_WIN_MIN_PROFIT_CENTS) return false;
  if (fullCostBasisCents <= 0n) return false;
  // realized * 100 / cost >= 25 → realized >= 0.25 * cost.
  return realizedCents * 100n >= TRADE_WIN_MIN_RETURN_PCT * fullCostBasisCents;
}

function feeBpsForUser(isVipUser: boolean): bigint {
  // Convert percentage → basis points so we stay in BigInt math. 3% → 300, 1% → 100.
  const pct = isVipUser ? VIP_TRADING_FEE_PCT : TRADING_FEE_PCT;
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
 * VIP Clans: when a stock is clan-scoped, only current members of the
 * owning clan can buy or sell. The membership check runs inside the
 * trade transaction so a user who leaves a clan mid-flight loses
 * access immediately. (The leaveClan flow runs its own
 * FORCE_LIQUIDATION pass on every clan-scoped holding the user owns,
 * so by the time control returns to the caller they have zero shares
 * to sell anyway — this gate guards the BUY side.)
 *
 * Pricing, fees, and bonding-curve mechanics are unchanged for
 * clan-scoped stocks. Only the access check is different.
 */
async function assertClanAccessForTrade(
  tx: Prisma.TransactionClient,
  stock: { id: string; clanId: string | null },
  userId: string,
): Promise<void> {
  if (!stock.clanId) return;
  const member = await tx.clanMember.findUnique({
    where: { userId },
    select: { clanId: true },
  });
  if (!member || member.clanId !== stock.clanId) {
    throw new NotClanMemberError(stock.clanId, userId);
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
  // FORCE_LIQUIDATION rows are inserted by the admin force-delete
  // settlement path, never with an idempotency key. They can't be
  // replayed by this code path; bail out so we don't smuggle a
  // settlement row into a user-facing trade response shape.
  if (existing.type !== 'BUY' && existing.type !== 'SELL') return null;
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
  /** Current cash balance, used to seed applyBalanceChange's
   *  `preloadedUser` so the SOT helper doesn't re-read the row. */
  cashBalance: bigint;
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
      cashBalance: true,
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
    cashBalance: u.cashBalance,
    hasFirstTrade: Boolean(milestones.first_trade),
    referredByUserId: u.referredByUserId,
  };
}

/**
 * Carrier for the trade context the deferred post-commit writes need.
 * Populated inside the trade transaction (where the user/stock state
 * is live) and consumed after commit by `writeDeferredTradeArtifacts`
 * so closures don't have to re-derive the values.
 */
type PostTxContext = {
  tradeId: string;
  stockId: string;
  stockTicker: string;
  creatorUserId: string;
  traderUserId: string;
  traderUsername: string;
  /** True if the buyer had already done a trade before this one. We
   *  use this to skip the engagement-milestone write on every
   *  non-first trade — it's a no-op anyway but the read+write was
   *  costing ~50ms inside the SERIALIZABLE block. */
  traderHasFirstTrade: boolean;
  /** Current curve price in integer cents AFTER the trade commits.
   *  Captured here so `priceHistory.create` doesn't have to re-read
   *  the stock row outside the tx. */
  priceCentsAfterTrade: bigint;
  /** Cash flow this trade contributes to the trending hourly bucket.
   *  BUY: cashCents. SELL: grossCashCents. Sign-positive on both sides
   *  by design — see upsertStockTradeWindow's comment. */
  volumeCents: bigint;
  side: 'BUY' | 'SELL';
  notificationPreview: string;
  /** Platform-fee audit data. The fee was already debited as part of
   *  applyBalanceChange's TRADE_BUY/SELL row (amountCents bundled the
   *  fee in); the PLATFORM_FEE row here is informational so reporting
   *  can break the cash delta into "principal vs fee." Written
   *  post-commit because it's purely audit and not on the critical
   *  path of the trade math. Skipped when feeCents is 0n. */
  feeCents: bigint;
  /** Balance after the trade — needed to fill balanceBefore/After
   *  on the PLATFORM_FEE Transaction row (the fee is a zero-delta
   *  audit anchor; both before and after equal the post-trade
   *  balance). */
  balanceAfterCents: bigint;
};

/**
 * Runs the writes that used to live INSIDE the trade transaction:
 * the priceHistory chart-point, the StockTradeWindow trending bucket,
 * the buyer's first-trade engagement milestone, and the creator's
 * BUY_ON_YOUR_STOCK / SELL_ON_YOUR_STOCK bell row + its socket fan-out.
 *
 * All four are best-effort: the trade is already durable, so a hiccup
 * here is recoverable on the next trade (priceHistory) or just lossy
 * in a small way (a trending tick that won't be counted, a bell row
 * that doesn't render — both are eventually re-derived by the regular
 * cron / next trade). Failures are caught individually so one
 * collapsing write doesn't take down the others.
 *
 * Called via `deferPostTrade` from both executeBuy and executeSell so
 * the work counts toward `flushPendingTradeSideEffects()` for the
 * test harness.
 */
async function writeDeferredTradeArtifacts(ctx: PostTxContext): Promise<void> {
  await Promise.allSettled([
    prisma.priceHistory.create({
      data: { stockId: ctx.stockId, priceCents: ctx.priceCentsAfterTrade },
    }),
    upsertStockTradeWindow(prisma, ctx.stockId, ctx.volumeCents),
    // First-trade milestone only — every subsequent trade is a no-op
    // inside recordEngagement, so skip the read/write entirely.
    ctx.traderHasFirstTrade
      ? Promise.resolve()
      : recordEngagement(ctx.traderUserId, 'first_trade', prisma),
    // PLATFORM_FEE Transaction audit row. The real cash delta lives
    // on the TRADE_BUY/SELL row written inside applyBalanceChange;
    // this zero-delta row exists solely so accounting reports can
    // distinguish principal from fee. Deferred because the trade is
    // already durable.
    ctx.feeCents > 0n
      ? prisma.transaction.create({
          data: {
            userId: ctx.traderUserId,
            amountCents: 0n,
            balanceBeforeCents: ctx.balanceAfterCents,
            balanceAfterCents: ctx.balanceAfterCents,
            reason: 'PLATFORM_FEE',
            externalRef: `fee:${ctx.tradeId}`,
            metadata: {
              tradeId: ctx.tradeId,
              stockId: ctx.stockId,
              feeCents: ctx.feeCents.toString(),
            },
          },
        })
      : Promise.resolve(),
    // Notify the stock creator. Self-trades and muted recipients are
    // filtered inside notifyTradeOnYourStock. We broadcast each row
    // immediately on creation so the bell update lands as soon as
    // the row commits.
    (async () => {
      if (ctx.creatorUserId === ctx.traderUserId) return;
      const pending = await notifyTradeOnYourStock(prisma, {
        creatorUserId: ctx.creatorUserId,
        traderUserId: ctx.traderUserId,
        traderName: ctx.traderUsername,
        stockId: ctx.stockId,
        stockTicker: ctx.stockTicker,
        type: ctx.side,
        preview: ctx.notificationPreview,
      });
      for (const p of pending) {
        broadcastNotificationNew(p.recipientUserId, p.notification);
      }
    })(),
  ]);
}

export async function executeBuy(input: ExecuteTradeInput): Promise<ExecuteTradeResult> {
  // Phase 1 perf investigation: see createTradeTimer above for the full
  // bucket list. `tStart` anchors the totalMs we emit at the end.
  const timer = createTradeTimer();
  const tStart = performance.now();

  // Drain any pending badge work from this user's PRIOR trade — see
  // awaitPendingBadgeWork for the SSI rationale. In the common case
  // (user pauses between trades) this is a no-op; in the burst case
  // it costs roughly what the pre-fix awaited badge call used to.
  await timer.timed('awaitBadgesMs', () => awaitPendingBadgeWork(input.userId));

  // Read VIP status BEFORE the transaction so the trade tx doesn't
  // accumulate a Subscription read in its predicate set. The window
  // between this read and the trade commit is sub-second; if the user
  // cancels VIP during that window they pay the wrong fee for one
  // trade — acceptable given the alternative is Serializable conflicts
  // under contention with the existing cashBalance updates.
  const isVipUser = await timer.timed('vipMs', () => isVip(input.userId));
  const tTx0 = performance.now();
  const { result, broadcast, pendingNotifications, postTxContext } = await prisma.$transaction(
    async (
      tx,
    ): Promise<{
      result: ExecuteTradeResult;
      broadcast: BroadcastTradeInput | null;
      pendingNotifications: PendingNotification[];
      postTxContext: PostTxContext | null;
    }> => {
      const tradeId = tradeIdFor(input.idempotencyKey);
      if (input.idempotencyKey) {
        const replay = await timer.timed('replayMs', () => replayTrade(tx, tradeId));
        if (replay) {
          return { result: replay, broadcast: null, pendingNotifications: [], postTxContext: null };
        }
      }

      // Fan the independent reads in parallel — stock, user, and the
      // user's existing holding (if any) don't depend on each other.
      // The clan-access check stays serial-after-stock so we only
      // touch ClanMember when the stock is clan-scoped (avoids adding
      // a ClanMember predicate to every trade's Serializable footprint).
      const tRead0 = performance.now();
      const [stockRow, user, existingHolding] = await Promise.all([
        tx.stock.findUnique({ where: { id: input.stockId } }),
        loadUserOrThrow(tx, input.userId),
        tx.holding.findUnique({
          where: { userId_stockId: { userId: input.userId, stockId: input.stockId } },
        }),
      ]);
      if (!stockRow) throw new StockNotFoundError(input.stockId);
      assertTradable(stockRow);
      await assertClanAccessForTrade(tx, stockRow, input.userId);
      timer.mark('readMs', performance.now() - tRead0);
      const stock = stockRow;
      const feeBps = feeBpsForUser(isVipUser);

      // Resolve mode → (cashSpent excluding fee, shares delivered).
      const tCalc0 = performance.now();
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
      timer.mark('calcMs', performance.now() - tCalc0);

      // Creators are NO LONGER capped at 30% of supply. The earlier
      // anti-rug rule got in the way of one of the game's core
      // dynamics — pumping your own stock and then dumping it is a
      // legitimate move; anti-rug protection just made the curve
      // feel like a chore. Server now mirrors the client: the only
      // hard buy gate is "do you have the cash."

      // Debit user balance via the single source of truth. The guarded UPDATE
      // inside applyBalanceChange handles the insufficient-funds race.
      // `skipExternalRefCheck` skips the duplicate-detect lookup on
      // Transaction.externalRef — the outer `replayTrade` already proved
      // this tradeId is fresh, so the second check is wasted DB time.
      // `preloadedUser` skips applyBalanceChange's own user re-read —
      // we already have the row from `loadUserOrThrow` above.
      const { newBalanceCents } = await timer.timed('balanceMs', () =>
        applyBalanceChange(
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
            skipExternalRefCheck: true,
            preloadedUser: {
              id: user.id,
              cashBalance: user.cashBalance,
              isBanned: user.isBanned,
              banReason: user.banReason,
            },
          },
          tx,
        ),
      );

      // Single combined stock-state mutation. We compute every delta
      // locally from the already-loaded row so curve update, graduation,
      // holderCount, and maxCashIn collapse into one round-trip. The
      // Serializable isolation level guards us against a concurrent
      // modification — any conflicting writer hits a serialization
      // failure and retries.
      //
      // `totalCashSpentCents` / `costBasisCents` answer different
      // questions: avg-cost display uses the former, realized P&L the
      // latter. `costBasisCents` includes the buy fee so a no-movement
      // round-trip realizes -(buyFee + sellFee).
      const buyCostBasisDelta = cashCents + feeCents;
      const isNewHolder = !existingHolding;
      const newCashIn = stock.cashIn + cashCents;
      const graduated = !stock.listedAt && newCashIn >= LISTING_THRESHOLD_CENTS;
      const shouldBumpMax = newCashIn > stock.maxCashInCents;
      const now = new Date();
      const postGraduateStock = await timer.timed('curveMs', () =>
        tx.stock.update({
          where: { id: stock.id },
          data: {
            cashIn: { increment: cashCents },
            sharesOut: { increment: shares },
            volume24hCents: { increment: cashCents },
            lastTradedAt: now,
            ...(graduated ? { status: 'LISTED' as const, listedAt: now } : {}),
            ...(shouldBumpMax ? { maxCashInCents: newCashIn } : {}),
            ...(isNewHolder ? { holderCount: { increment: 1 } } : {}),
          },
        }),
      );

      const holding: Holding = await timer.timed('holdingsMs', () => {
        if (existingHolding) {
          return tx.holding.update({
            where: { id: existingHolding.id },
            data: {
              shares: existingHolding.shares + shares,
              totalCashSpentCents: existingHolding.totalCashSpentCents + cashCents,
              costBasisCents: existingHolding.costBasisCents + buyCostBasisDelta,
            },
          });
        }
        return tx.holding.create({
          data: {
            userId: user.id,
            stockId: stock.id,
            shares,
            totalCashSpentCents: cashCents,
            costBasisCents: buyCostBasisDelta,
          },
        });
      });

      const fillPrice = (cashCents + shares - 1n) / shares;
      const trade = await timer.timed('tradeMs', () =>
        tx.trade.create({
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
        }),
      );

      // priceHistory, the trending hourly bucket, the buyer's
      // first-trade milestone, and the creator's bell-row are all
      // moved OUT of the trade transaction (perf-findings.md #2).
      // Their writes don't affect balance/curve correctness, and
      // keeping them inside was contributing ~150–200ms of
      // SERIALIZABLE round-trip time per trade. Deferred work runs
      // post-commit via `deferPostTrade`; failures are swallowed
      // because the trade itself is already durable. We capture the
      // post-tx state needed by each deferred write here so the
      // closures don't have to re-read it.
      const postTxPriceCents = priceCents(postGraduateStock.cashIn, postGraduateStock.sharesOut);

      // Referral bonus stays inside the tx: it's a balance change for
      // both referrer and referred, and atomicity with the rest of
      // the trade is the whole point of the existing externalRef
      // guard.
      const referralOutcome = await timer.timed('referralMs', () =>
        maybePayReferralBonus(tx, user),
      );

      // Referral notifications stay in pendingNotifications because
      // their row creation already happened inside maybePayReferralBonus.
      const pendingNotifications = [...referralOutcome.pendingNotifications];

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
      // Context the post-commit deferred writes need. Captured here
      // (inside the tx scope, where user/stock/cashCents are live)
      // so the closures below don't have to re-derive them.
      const postTxContext: PostTxContext = {
        tradeId,
        stockId: postGraduateStock.id,
        stockTicker: postGraduateStock.ticker,
        creatorUserId: postGraduateStock.creatorId,
        traderUserId: user.id,
        traderUsername: user.username,
        traderHasFirstTrade: user.hasFirstTrade,
        priceCentsAfterTrade: postTxPriceCents,
        volumeCents: cashCents,
        side: 'BUY',
        notificationPreview: `@${user.username} bought ${formatCentsForPreview(cashCents)} of $${postGraduateStock.ticker}`,
        feeCents,
        balanceAfterCents: newBalanceCents,
      };
      return { result, broadcast, pendingNotifications, postTxContext };
    },
    { isolationLevel: 'Serializable' },
  );
  timer.mark('txMs', performance.now() - tTx0);

  // In-process socket emits to other listeners (the trader's own UI
  // gets the result via the HTTP response). Fire-and-forget.
  const tSocket0 = performance.now();
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  // Drop the markets-list cache so the next visit reads the fresh
  // post-trade price + 24h change. Without this, /stocks could show
  // a 60-second-stale price while /s/[ticker] shows the live one —
  // the inconsistency surfaced as "$0.1551 in markets, $0.2289 on
  // detail" right after a big trade. Synchronous in-memory write.
  invalidateDiscoveryCache();
  // Skip side effects on idempotent replays (no broadcast → replay
  // path hit). Real executions always include a broadcast.
  if (broadcast && postTxContext) {
    // Deferred writes that used to live INSIDE the trade tx. Order
    // doesn't matter between them; each is independently best-effort.
    deferPostTrade(() => writeDeferredTradeArtifacts(postTxContext));
    // broadcastStockUpdate does an extra `load24hBaseline` DB read
    // before fanning out via Socket.IO. Defer so the trader's HTTP
    // response doesn't wait on a query that only feeds other
    // connected clients.
    deferPostTrade(() => broadcastStockUpdate(broadcast));
    deferPostTrade(async () => {
      trackEvent({
        userId: input.userId,
        event: 'trade_executed',
        properties: {
          kind: 'BUY',
          stock_id: result.stock.id,
          ticker: result.stock.ticker,
          cash_cents: result.trade.totalCents,
          shares: result.trade.shares,
          fee_cents: result.trade.feeCents,
        },
      });
      if (result.graduated) {
        trackEvent({
          userId: input.userId,
          event: 'stock_listed',
          properties: {
            stock_id: result.stock.id,
            ticker: result.stock.ticker,
            time_to_list_hours:
              result.stock.listedAt && result.stock.createdAt
                ? (result.stock.listedAt.getTime() - result.stock.createdAt.getTime()) /
                  (60 * 60 * 1000)
                : null,
          },
        });
      }
    });
    // socketMs covers the synchronous kick-off: the pendingNotifications
    // fan-out plus the two `deferPostTrade(...)` calls (which themselves
    // run the body synchronously to obtain a Promise — the awaited work
    // inside happens after we've returned).
    timer.mark('socketMs', performance.now() - tSocket0);
    // Badge work runs AFTER the response, serialized per-user. The
    // per-user chain preserves the SSI-safety the original awaited
    // call was guarding (this user's next trade waits for this badge
    // UPDATE to land); other users' trades aren't blocked.
    // `badgesMs` no longer contributes to user-visible latency.
    scheduleBadgeWork(input.userId);
  } else {
    timer.mark('socketMs', performance.now() - tSocket0);
  }
  emitTradePerf('BUY', result.trade.id, timer, performance.now() - tStart);
  return result;
}

export async function executeSell(input: ExecuteTradeInput): Promise<ExecuteTradeResult> {
  // Phase 1 perf investigation — symmetric to executeBuy; see createTradeTimer.
  const timer = createTradeTimer();
  const tStart = performance.now();

  // Drain any pending badge work from this user's prior trade — see
  // awaitPendingBadgeWork for the SSI rationale.
  await timer.timed('awaitBadgesMs', () => awaitPendingBadgeWork(input.userId));

  // Read VIP status outside the transaction — see executeBuy for the
  // rationale (Serializable predicate-set bloat avoidance).
  const isVipUser = await timer.timed('vipMs', () => isVip(input.userId));
  const tTx0 = performance.now();
  const { result, broadcast, pendingNotifications, postTxContext } = await prisma.$transaction(
    async (
      tx,
    ): Promise<{
      result: ExecuteTradeResult;
      broadcast: BroadcastTradeInput | null;
      pendingNotifications: PendingNotification[];
      postTxContext: PostTxContext | null;
    }> => {
      const tradeId = tradeIdFor(input.idempotencyKey);
      if (input.idempotencyKey) {
        const replay = await timer.timed('replayMs', () => replayTrade(tx, tradeId));
        if (replay) {
          return { result: replay, broadcast: null, pendingNotifications: [], postTxContext: null };
        }
      }

      // See executeBuy: fan independent reads in parallel, keep the
      // clan check serial-after-stock so ClanMember only joins the
      // Serializable predicate set when the stock is clan-scoped.
      const tRead0 = performance.now();
      const [stockRow, user, existingHolding] = await Promise.all([
        tx.stock.findUnique({ where: { id: input.stockId } }),
        loadUserOrThrow(tx, input.userId),
        tx.holding.findUnique({
          where: { userId_stockId: { userId: input.userId, stockId: input.stockId } },
        }),
      ]);
      if (!stockRow) throw new StockNotFoundError(input.stockId);
      assertTradable(stockRow);
      await assertClanAccessForTrade(tx, stockRow, input.userId);
      timer.mark('readMs', performance.now() - tRead0);
      const stock = stockRow;
      const feeBps = feeBpsForUser(isVipUser);

      if (!existingHolding || existingHolding.shares <= 0n) {
        throw new InsufficientHoldingError(existingHolding?.shares ?? 0n, 0n);
      }

      const tCalc0 = performance.now();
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
      const remaining = existingHolding.shares - shares;
      const fullyLiquidated = remaining <= 0n;
      timer.mark('calcMs', performance.now() - tCalc0);

      // Single stock-state mutation: curve update + holderCount decrement
      // (when this sell zeros the position). Folding the holderCount
      // change in here saves a round-trip and a re-read of the row.
      const updatedStock = await timer.timed('curveMs', () =>
        tx.stock.update({
          where: { id: stock.id },
          data: {
            cashIn: { decrement: grossCashCents },
            sharesOut: { decrement: shares },
            volume24hCents: { increment: grossCashCents },
            lastTradedAt: new Date(),
            ...(fullyLiquidated ? { holderCount: { decrement: 1 } } : {}),
          },
        }),
      );

      const holding: Holding | null = await timer.timed('holdingsMs', async () => {
        if (fullyLiquidated) {
          await tx.holding.delete({ where: { id: existingHolding.id } });
          return null;
        }
        // BigInt-safe proportional scale: multiply first, then divide. Floors
        // by integer division — the dust drops out of cost basis, which
        // benefits the user (slightly lower avg cost on the kept shares).
        const scaledTotalCashSpent =
          (existingHolding.totalCashSpentCents * remaining) / existingHolding.shares;
        const scaledCostBasis =
          (existingHolding.costBasisCents * remaining) / existingHolding.shares;
        return tx.holding.update({
          where: { id: existingHolding.id },
          data: {
            shares: remaining,
            totalCashSpentCents: scaledTotalCashSpent,
            costBasisCents: scaledCostBasis,
          },
        });
      });

      // Persist realized P&L for the weekly traders leaderboard. The row
      // gets bucketed into the Sunday-00:00-UTC start of the week the sell
      // happened in; the leaderboard query just sums by (userId,
      // weekStart === current week). Rows live forever — board filters
      // by weekStart, never deletes.
      await timer.timed('realizedPnlMs', () =>
        tx.realizedPnl.create({
          data: {
            userId: user.id,
            stockId: stock.id,
            amountCents: realizedCents,
            weekStart: weekStart(),
          },
        }),
      );

      // Credit net cash to the user. See executeBuy for the rationale
      // on `skipExternalRefCheck` and `preloadedUser` — same shape,
      // saves ~100ms of redundant lookups inside the SERIALIZABLE
      // block.
      const { newBalanceCents } = await timer.timed('balanceMs', () =>
        applyBalanceChange(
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
            skipExternalRefCheck: true,
            preloadedUser: {
              id: user.id,
              cashBalance: user.cashBalance,
              isBanned: user.isBanned,
              banReason: user.banReason,
            },
          },
          tx,
        ),
      );

      const fillPrice = (grossCashCents + shares - 1n) / shares;
      const trade = await timer.timed('tradeMs', () =>
        tx.trade.create({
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
        }),
      );

      // priceHistory + StockTradeWindow + engagement milestone +
      // creator notification all move OUT of the SERIALIZABLE block,
      // matching the buy-side restructure. See PostTxContext /
      // writeDeferredTradeArtifacts for the rationale.
      const postTxPriceCents = priceCents(updatedStock.cashIn, updatedStock.sharesOut);

      const referralOutcome = await timer.timed('referralMs', () =>
        maybePayReferralBonus(tx, user),
      );

      const pendingNotifications = [...referralOutcome.pendingNotifications];

      const result: ExecuteTradeResult = {
        stock: updatedStock,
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
        // Compare against the FULL pre-sell position cost basis so
        // partial sells on a freshly-pumped AMM stock can't trip
        // the modal — see the comment on `isWinShareEligible`.
        winShareEligible: isWinShareEligible(realizedCents, existingHolding.costBasisCents),
        realizedPnlCents: realizedCents,
      };
      const broadcast: BroadcastTradeInput = {
        stock: updatedStock,
        trade: {
          id: trade.id,
          type: 'SELL',
          totalCents: grossCashCents,
          createdAt: trade.createdAt,
        },
        user: { id: user.id, username: user.username },
      };
      const postTxContext: PostTxContext = {
        tradeId,
        stockId: updatedStock.id,
        stockTicker: updatedStock.ticker,
        creatorUserId: updatedStock.creatorId,
        traderUserId: user.id,
        traderUsername: user.username,
        traderHasFirstTrade: user.hasFirstTrade,
        priceCentsAfterTrade: postTxPriceCents,
        volumeCents: grossCashCents,
        side: 'SELL',
        notificationPreview: `@${user.username} sold ${formatCentsForPreview(netCashCents)} of $${updatedStock.ticker}`,
        feeCents,
        balanceAfterCents: newBalanceCents,
      };
      return { result, broadcast, pendingNotifications, postTxContext };
    },
    { isolationLevel: 'Serializable' },
  );
  timer.mark('txMs', performance.now() - tTx0);

  const tSocket0 = performance.now();
  for (const p of pendingNotifications) {
    broadcastNotificationNew(p.recipientUserId, p.notification);
  }
  invalidateDiscoveryCache();
  if (broadcast && postTxContext) {
    deferPostTrade(() => writeDeferredTradeArtifacts(postTxContext));
    deferPostTrade(() => broadcastStockUpdate(broadcast));
    deferPostTrade(async () => {
      trackEvent({
        userId: input.userId,
        event: 'trade_executed',
        properties: {
          kind: 'SELL',
          stock_id: result.stock.id,
          ticker: result.stock.ticker,
          cash_cents: result.trade.totalCents,
          shares: result.trade.shares,
          fee_cents: result.trade.feeCents,
          realized_pnl_cents: result.realizedPnlCents,
          win_share_eligible: result.winShareEligible,
        },
      });
    });
    timer.mark('socketMs', performance.now() - tSocket0);
    // See executeBuy: badges run after the response via a per-user
    // serialized chain so SSI safety holds but the trader's response
    // doesn't wait.
    scheduleBadgeWork(input.userId);
  } else {
    timer.mark('socketMs', performance.now() - tSocket0);
  }
  emitTradePerf('SELL', result.trade.id, timer, performance.now() - tStart);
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
  // Server-side analytics for the payout. Fired once per referred-user
  // first trade — the surrounding `if (existing) return` guard keeps it
  // idempotent across replay calls.
  trackEvent({
    userId: referrer.id,
    event: 'referral_paid_out',
    properties: {
      referrer_user_id: referrer.id,
      new_user_id: user.id,
      bonus_cents: REFERRAL_REWARD_CENTS,
    },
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
 * Trade audit log on every read.
 *
 * Used to run inside the trade transaction; now runs post-commit
 * via deferPostTrade (perf-findings.md #2). Accepts either a
 * PrismaClient (post-commit path) or a Prisma.TransactionClient
 * (legacy in-tx path, kept for callers that may need it).
 *
 * Uses Prisma upsert against the @@unique([stockId, hourBucket])
 * constraint — no read-then-write race window.
 */
async function upsertStockTradeWindow(
  client: PrismaClient | Prisma.TransactionClient,
  stockId: string,
  cashCents: bigint,
): Promise<void> {
  if (cashCents <= 0n) return;
  const bucket = hourBucket();
  await client.stockTradeWindow.upsert({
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

/**
 * Phase 7 follow-on: post-trade badge work. Runs OUTSIDE the trade
 * transaction (after commit) for two reasons:
 *
 *   1. Inflating the trade transaction's predicate-lock footprint
 *      with badge reads (UserBadge, Subscription, Purchase) would
 *      put us back in the SERIALIZABLE-conflict territory we fought
 *      out of in Phase 7 chunk 3.
 *   2. Badge writes that fail (e.g. unique-constraint races) must
 *      not roll back the trade itself.
 *
 * Failures here are logged-and-swallowed by callers via .catch(),
 * because the trade succeeded — a missed badge award is recoverable
 * (next trade re-checks) but a failed trade rollback would corrupt
 * the user's experience.
 */
async function applyPostTradeBadges(userId: string): Promise<void> {
  // Bump peak net worth FIRST — checkAndAwardPersistentTiers reads
  // peakNetWorthCents to gate the grind paths.
  await bumpPeakNetWorth(userId);
  await checkAndAwardPersistentTiers(userId);
  // Mythic recompute does a global pass over all users. Gate by a
  // cheap challenger check so an idle trader's small trade doesn't
  // pay the cost of scanning every user.
  if (await couldChallengeMythic(userId)) {
    await recomputeMythic();
  }
}

export { applyPostTradeBadges };
