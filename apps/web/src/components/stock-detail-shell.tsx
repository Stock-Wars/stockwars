'use client';

import { InfoTooltip } from '@/components/info-tooltip';
import { ShareButton } from '@/components/sharing/ShareButton';
import { StockChart } from '@/components/stock-chart';
import { StockComments } from '@/components/stock-comments';
import { LikeButton } from '@/components/stocks/like-button';
import { WinShareModal } from '@/components/trades/WinShareModal';
import { Button } from '@/components/ui/button';
import { type StockUpdatePayload, useStockLive } from '@/hooks/use-stock-live';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import {
  ApiError,
  type HoldingDTO,
  type StockDetailResponse,
  type TradeMode,
  type TradeResponse,
  formatDollars,
  formatPctOfSupply,
  formatPrice,
} from '@stockwars/api-client';
import {
  CREATOR_INITIAL_BUYIN_CENTS,
  CREATOR_MAX_HOLD_PCT,
  TOTAL_SUPPLY,
  TRADING_FEE_PCT,
  cashForBuyShares,
  cashForShares,
  listingProgressPct,
  priceCentiCents,
  sharesForCash,
} from '@stockwars/config';
import { Eye } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const RECENT_TRADES_CAP = 50;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; detail: StockDetailResponse; cashBalanceCents: string }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string };

export function StockDetailShell({ ticker }: { ticker: string }) {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  const reload = useCallback(async () => {
    try {
      const [detail, portfolio] = await Promise.all([
        api.getStockByTicker(ticker),
        api.portfolio(),
      ]);
      setState({ kind: 'ready', detail, cashBalanceCents: portfolio.cashBalanceCents });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'not_found' });
      } else {
        setState({ kind: 'error', message: 'Could not load stock.' });
      }
    }
  }, [api, ticker]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }
    setState({ kind: 'loading' });
    reload();
  }, [isLoaded, isSignedIn, reload, router]);

  // ALL hooks must run before ANY early return — otherwise React sees a
  // different hook count between the first (loading) render and the first
  // ready render and throws "Rendered more hooks than during the previous
  // render". Pull the inputs out with safe sentinels and let the hook
  // re-initialize when the real stock id arrives.
  const stockIdForSession = state.kind === 'ready' ? state.detail.stock.id : '';
  const priceCentiForSession = state.kind === 'ready' ? state.detail.stock.priceCentiCents : '0';
  const sessionStart = useSessionStartPrice(stockIdForSession, priceCentiForSession);

  const liveStockId = state.kind === 'ready' ? state.detail.stock.id : null;
  const onLiveUpdate = useCallback((payload: StockUpdatePayload) => {
    setState((prev) => {
      if (prev.kind !== 'ready') return prev;
      if (prev.detail.stock.id !== payload.stockId) return prev;
      return { ...prev, detail: applyLiveUpdate(prev.detail, payload) };
    });
  }, []);
  useStockLive(liveStockId, onLiveUpdate);

  // Phase 4 follow-up: fire a view event once per detail mount.
  // The server is idempotent per (user, stock) so reloads + back-
  // forwards don't inflate the count; this is just our cue to
  // record that the user looked. Patch local state with the
  // server's authoritative count so the user sees their own view
  // reflected immediately (the detail payload was fetched BEFORE
  // the view fired, so a first-time viewer would otherwise see
  // a one-too-low count until the next page load).
  useEffect(() => {
    if (!liveStockId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.recordStockView(liveStockId);
        if (cancelled) return;
        setState((prev) =>
          prev.kind === 'ready' && prev.detail.stock.id === liveStockId
            ? {
                ...prev,
                detail: {
                  ...prev.detail,
                  stock: { ...prev.detail.stock, viewerCount: res.viewerCount },
                },
              }
            : prev,
        );
      } catch {
        // Silent — view counts are best-effort.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, liveStockId]);

  if (state.kind === 'loading')
    return <p className="text-brand-textSecondary">Loading {ticker}…</p>;
  if (state.kind === 'error') return <p className="text-brand-down">{state.message}</p>;
  if (state.kind === 'not_found')
    return (
      <div className="rounded-2xl border border-border bg-brand-surface p-8 text-center">
        <p className="mb-2 font-display text-2xl text-brand-textPrimary">No such ticker</p>
        <p className="text-brand-textSecondary">{ticker} hasn&apos;t been launched yet.</p>
      </div>
    );

  const { detail, cashBalanceCents } = state;
  const {
    stock,
    topHolders,
    recentTrades,
    priceChangePct,
    priceChangeWindow,
    concentrationWarning,
    creator,
    isTrending,
    viewerLiked,
  } = detail;

  return (
    <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
      <section>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              {stock.status === 'LISTED' ? 'Listed' : 'Active'}
              {creator ? ` · by @${creator.username}` : ''}
            </p>
            {/* Display name is the meme — pump.fun-style hero. Ticker drops to a
                secondary mono label so the URL/ticker still feels grounded. */}
            <h1 className="font-display text-5xl font-bold text-brand-textPrimary">
              {stock.displayName}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-mono text-sm text-brand-textSecondary">${stock.ticker}</p>
              {isTrending ? (
                <span className="rounded-full border border-brand-lime/30 bg-brand-lime/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
                  Trending
                </span>
              ) : null}
              <LikeButton
                stockId={stock.id}
                liked={viewerLiked}
                count={stock.likeCount}
                onUpdated={({ liked, count }) =>
                  setState((prev) =>
                    prev.kind === 'ready'
                      ? {
                          ...prev,
                          detail: {
                            ...prev.detail,
                            viewerLiked: liked,
                            stock: { ...prev.detail.stock, likeCount: count },
                          },
                        }
                      : prev,
                  )
                }
              />
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-brand-textSecondary">
                <Eye size={12} strokeWidth={2.25} />
                {stock.viewerCount}
              </span>
            </div>
            {stock.description ? (
              <p className="mt-2 max-w-xl text-sm text-brand-textSecondary">{stock.description}</p>
            ) : null}
          </div>
          <div className="flex flex-col items-end gap-2 text-right">
            <ShareButton
              size="sm"
              anchor="right"
              message={{
                context: 'stock',
                data: {
                  ticker: stock.ticker,
                  name: stock.displayName,
                  change24hBps: Math.round(priceChangePct * 100),
                  url: `${siteOrigin()}/s/${encodeURIComponent(stock.ticker)}`,
                },
              }}
            />
            <div className="font-mono text-4xl text-brand-lime">
              {formatPrice(stock.priceCentiCents)}
            </div>
            <ChangeBadge pct={priceChangePct} window={priceChangeWindow} />
            <SessionDelta
              startPriceCentiCents={sessionStart.price}
              currentPriceCentiCents={stock.priceCentiCents}
              onReset={sessionStart.reset}
            />
          </div>
        </div>

        <div className="mb-6">
          <StockChart stockId={stock.id} ticker={stock.ticker} />
        </div>

        <div className="mb-6">
          <StockComments stockId={stock.id} />
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat
            label="Market cap"
            value={formatDollars(stock.marketCapCents, { compact: true })}
            info="What this stock would be worth if every share traded at the current price."
          />
          <Stat label="Holders" value={String(stock.holderCount)} />
          <Stat
            label="24h volume"
            value={formatDollars(stock.volume24hCents, { compact: true })}
            info="Total cash traded on this stock in the last 24 hours."
          />
          <Stat
            label="ATH price"
            value={formatPrice(stock.athPriceCentiCents)}
            info="All-time high — the highest price this stock has ever hit."
          />
        </div>

        {stock.status !== 'LISTED' ? (
          <div className="mb-6 rounded-2xl border border-border bg-brand-surface p-5">
            <div className="mb-2 flex items-center justify-between font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              <span className="inline-flex items-center gap-1">
                Listing progress
                <InfoTooltip content="Stocks 'list' when their total cash traded hits $1M, locking them in permanently. This shows how close this stock is." />
              </span>
              {/* Same precision rule as top-holders %: 2 decimals normally,
                  4 decimals when 2 would round to 0.00. Without this the bar
                  reads '0.1%' for any tiny progress and looks frozen across
                  small trades. */}
              <span>{formatPctOfSupply(stock.listingProgressPct)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-brand-surfaceElev">
              <div
                className="h-full bg-brand-lime"
                style={{ width: `${Math.min(100, stock.listingProgressPct)}%` }}
              />
            </div>
          </div>
        ) : null}

        <div className="mb-8 rounded-2xl border border-border bg-brand-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-lg text-brand-textPrimary">Top holders</h2>
            {concentrationWarning ? (
              <span className="rounded-full bg-brand-down/20 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-down">
                Concentrated
              </span>
            ) : null}
          </div>
          {topHolders.length === 0 ? (
            <p className="text-sm text-brand-textSecondary">No holders yet.</p>
          ) : (
            // Phase 2.6.2 Fix 3: cap visible height (~10 rows) and scroll
            // within. Server is also capped at 50, so the inner list is
            // never huge — this is just a tidy bound on page growth.
            <div className="max-h-[400px] overflow-y-auto pr-2 stockwars-scroll">
              <ul className="space-y-2">
                {topHolders.map((h) => (
                  <li
                    key={h.userId}
                    className="flex items-center justify-between font-mono text-sm"
                  >
                    <span className="text-brand-textPrimary">
                      @{h.username}
                      {h.isCreator ? (
                        <span className="ml-2 rounded-full bg-brand-gold/20 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-gold">
                          Creator
                        </span>
                      ) : null}
                    </span>
                    <span className="text-brand-textSecondary">
                      {formatPctOfSupply(h.pctOfSupply)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-border bg-brand-surface p-5">
          <h2 className="mb-3 font-display text-lg text-brand-textPrimary">Recent trades</h2>
          {recentTrades.length === 0 ? (
            <p className="text-sm text-brand-textSecondary">No trades yet.</p>
          ) : (
            // Phase 2.6.2 Fix 2: bounded scrollable container so a noisy stock
            // doesn't push the rest of the page out of view. Server caps at
            // 50 newest trades — the scroll just makes that fit a fixed slot.
            <div className="max-h-[400px] overflow-y-auto pr-2 stockwars-scroll">
              <ul className="divide-y divide-border">
                {recentTrades.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center justify-between py-2 font-mono text-sm"
                  >
                    <span className="text-brand-textPrimary">
                      @{t.username}
                      <span
                        className={`ml-2 rounded px-1.5 py-0.5 text-[10px] uppercase tracking-wider ${
                          t.type === 'BUY'
                            ? 'bg-brand-up/20 text-brand-up'
                            : 'bg-brand-down/20 text-brand-down'
                        }`}
                      >
                        {t.type}
                      </span>
                    </span>
                    <span className="text-brand-textSecondary">{formatDollars(t.totalCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      <aside>
        <TradePanel detail={detail} cashBalanceCents={cashBalanceCents} onTraded={reload} />
      </aside>
    </div>
  );
}

/**
 * Merge a `stock:updated` socket payload into the existing detail snapshot.
 * The broadcast carries the raw curve state plus a new latest trade — every
 * other display field (priceCentiCents, listingProgressPct) is derived
 * client-side from the same helpers the server uses, so the UI stays
 * pixel-consistent with what the next page-load would render.
 *
 * The trade is prepended and the list capped at RECENT_TRADES_CAP so a
 * busy stock can't grow the array without bound across a long session.
 * Duplicates of the same trade id are filtered out — the user who placed
 * the trade also receives the broadcast and may have already prepended it
 * via the trade-response code path.
 */
function applyLiveUpdate(
  detail: StockDetailResponse,
  payload: StockUpdatePayload,
): StockDetailResponse {
  const cashIn = BigInt(payload.cashIn);
  const sharesOut = BigInt(payload.sharesOut);
  const maxCashIn = BigInt(payload.maxCashInCents);
  const updatedStock = {
    ...detail.stock,
    cashIn: payload.cashIn,
    sharesOut: payload.sharesOut,
    priceCents: payload.priceCents,
    priceCentiCents: priceCentiCents(cashIn, sharesOut).toString(),
    marketCapCents: payload.marketCapCents,
    holderCount: payload.holderCount,
    volume24hCents: payload.volume24hCents,
    listingProgressPct: listingProgressPct(cashIn),
    maxCashInCents: payload.maxCashInCents,
    // ATH derives from maxCashInCents — same helper the server uses in
    // serialize.ts so display stays consistent across SSR + live updates.
    athPriceCentiCents: priceCentiCents(maxCashIn, 0n).toString(),
  };

  const incoming = {
    id: payload.latestTrade.id,
    userId: payload.latestTrade.userId,
    stockId: payload.stockId,
    type: payload.latestTrade.side,
    shares: '0',
    pricePerShareCents: '0',
    totalCents: payload.latestTrade.totalCents,
    feeCents: '0',
    createdAt: payload.latestTrade.timestamp,
    username: payload.latestTrade.username,
  };
  const deduped = detail.recentTrades.filter((t) => t.id !== incoming.id);
  const recentTrades = [incoming, ...deduped].slice(0, RECENT_TRADES_CAP);

  const { pct, window } = priceChangeFromPayload(cashIn, sharesOut, payload.priceCents24hAgo);

  return {
    ...detail,
    stock: updatedStock,
    recentTrades,
    marketCapCents: payload.marketCapCents,
    priceChangePct: pct,
    priceChangeWindow: window,
  };
}

/**
 * Mirror of the server's priceChangePct calculation in routes/stocks.ts.
 * Always promotes to centi-cents so sub-penny moves on early-curve stocks
 * don't get rounded into 0.00%. When the broadcast carries a 24h baseline
 * we use it; otherwise we fall back to the deterministic launch baseline
 * (every stock starts at the same curve point after the $500 buy-in).
 */
function priceChangeFromPayload(
  cashIn: bigint,
  sharesOut: bigint,
  priceCents24hAgo: string | null,
): { pct: number; window: '24h' | 'since_launch' } {
  const currentCC = priceCentiCents(cashIn, sharesOut);
  if (priceCents24hAgo) {
    const baselineCC = BigInt(priceCents24hAgo) * 100n;
    if (baselineCC > 0n) {
      const pct = Number(((currentCC - baselineCC) * 10_000n) / baselineCC) / 100;
      return { pct, window: '24h' };
    }
  }
  const launchSharesOut = sharesForCash(0n, 0n, CREATOR_INITIAL_BUYIN_CENTS);
  const launchCC = priceCentiCents(CREATOR_INITIAL_BUYIN_CENTS, launchSharesOut);
  if (launchCC <= 0n) return { pct: 0, window: 'since_launch' };
  const pct = Number(((currentCC - launchCC) * 10_000n) / launchCC) / 100;
  return { pct, window: 'since_launch' };
}

/**
 * Shape of a trade error body. Fields are union-style — the server only
 * populates the keys relevant to the specific failure code.
 */
type TradeErrorBody = {
  error?: string;
  message?: string;
  haveCents?: string;
  needCents?: string;
  maxSellableCents?: string;
  capCents?: string;
};

/**
 * Map a trade error to user-facing copy. The server's `message` field is the
 * default fallback for codes we don't have explicit copy for, but for the
 * common cases we synthesize friendlier messaging that pulls in dollar
 * amounts (insufficient balance, max sellable) so the user sees what they
 * have / what they can do without a separate fetch.
 */
function friendlyTradeError(status: number, body: TradeErrorBody | null): string {
  switch (body?.error) {
    case 'insufficient_balance':
      return body.haveCents
        ? `Not enough cash. You have ${formatDollars(body.haveCents)} available.`
        : 'Not enough cash.';
    case 'INSUFFICIENT_SELLABLE_VALUE':
      return body.maxSellableCents
        ? `You can only sell up to ${formatDollars(body.maxSellableCents)} right now.`
        : (body.message ?? 'You cannot sell that much right now.');
    case 'daily_extraction_exceeded':
      return body.message ?? "You've hit today's $25,000 sell cap. Try again tomorrow.";
    case 'min_trade_below':
      return 'Minimum trade is $1.00.';
    case 'creator_cap_exceeded':
      return body.message ?? 'Creators cannot hold more than 30% of their own stock.';
    case 'insufficient_holding':
      return "You don't have enough shares to sell that.";
    case 'stock_not_tradable':
      return 'This stock is not currently tradable.';
    case 'stock_not_found':
      return 'Stock not found.';
    case 'invalid_body':
      return 'Enter a valid amount.';
    default:
      if (status >= 500) return 'Something went wrong. Try again.';
      if (status === 429) return 'Slow down — too many trades in a short window.';
      return body?.message ?? 'Trade failed. Try again.';
  }
}

function Stat({ label, value, info }: { label: string; value: string; info?: string }) {
  return (
    <div className="rounded-xl border border-border bg-brand-surface p-3">
      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        <span>{label}</span>
        {info ? <InfoTooltip content={info} /> : null}
      </div>
      <div className="font-mono text-sm text-brand-textPrimary">{value}</div>
    </div>
  );
}

/**
 * Price change badge — Phase 2.5 v2 Fix 8. Window switches between "24h"
 * (stocks > 24h old) and "since launch" (newer stocks). Color rules:
 *   > 0 → brand-up (lime)
 *   < 0 → brand-down (red)
 *   = 0 → brand-textSecondary (gray) — `+0.00%` shouldn't read as "up"
 * Never renders an em-dash; the API guarantees a baseline either way.
 */
function ChangeBadge({ pct, window }: { pct: number; window: '24h' | 'since_launch' }) {
  const cls = pct > 0 ? 'text-brand-up' : pct < 0 ? 'text-brand-down' : 'text-brand-textSecondary';
  const sign = pct > 0 ? '+' : '';
  const label = window === '24h' ? '24h' : 'since launch';
  return (
    <div className={`font-mono text-sm ${cls}`}>
      {sign}
      {pct.toFixed(2)}% · {label}
    </div>
  );
}

// MAX button precomputation. Reuses the curve helpers from @stockwars/config
// so the client predicts the exact cap the server would enforce — buy/by-cash
// bounded by cashBalance; sell/by-cash bounded by holding-mark-to-market net
// of fee; etc. If the prediction drifts (e.g. someone else trades between
// our render and the user's click) the server still enforces the truth.
const FEE_BPS = BigInt(Math.round(TRADING_FEE_PCT * 10_000)); // 300

function feeOnGross(grossCents: bigint): bigint {
  if (grossCents <= 0n) return 0n;
  return (grossCents * FEE_BPS + 9_999n) / 10_000n;
}

function creatorRoomShares(
  stock: StockDetailResponse['stock'],
  viewerUserId: string | undefined,
): bigint | null {
  // Returns the additional shares the viewer (if creator) can still buy
  // before hitting the 30% cap. Null if the viewer isn't the creator.
  if (!viewerUserId || stock.creatorId !== viewerUserId) return null;
  const cap = (TOTAL_SUPPLY * BigInt(Math.round(CREATOR_MAX_HOLD_PCT * 10_000))) / 10_000n;
  // No way to know existing shares without holding info; caller passes that.
  return cap;
}

function TradePanel({
  detail,
  cashBalanceCents,
  onTraded,
}: {
  detail: StockDetailResponse;
  cashBalanceCents: string;
  onTraded: () => Promise<void>;
}) {
  const api = useAuthedApi();
  // Default to BUY — most common action and the spec calls it out explicitly.
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [mode, setMode] = useState<TradeMode>('cash');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maxSellableCents, setMaxSellableCents] = useState<bigint | null>(null);
  const [last, setLast] = useState<TradeResponse | null>(null);
  // Phase 5: trade-win share modal state. Set ONCE after a SELL whose
  // server flagged it eligible — closing the modal nulls it. The
  // server-side threshold check means the client can trust the flag
  // without re-deriving anything from realizedPnlCents.
  const [winModal, setWinModal] = useState<{
    tradeId: string;
    ticker: string;
    profitCents: bigint;
  } | null>(null);

  // Latest known holding: prefer the post-trade response, fall back to the
  // detail payload's viewerHolding so we can preview MAX before any trade.
  const myHolding: HoldingDTO | null = last?.holding ?? detail.viewerHolding;

  const cashBigInt = BigInt(cashBalanceCents);
  const stockCashIn = BigInt(detail.stock.cashIn);
  const stockSharesOut = BigInt(detail.stock.sharesOut);
  const myShares = myHolding ? BigInt(myHolding.shares) : 0n;
  const myUserId = myHolding?.userId; // present iff viewer holds anything

  const isCreator = myUserId !== undefined && detail.stock.creatorId === myUserId;
  const creatorMaxShares = isCreator ? creatorRoomShares(detail.stock, myUserId) : null;

  const maxValue = useMemo(
    () =>
      computeMax({
        side,
        mode,
        cashBalanceCents: cashBigInt,
        cashIn: stockCashIn,
        sharesOut: stockSharesOut,
        myShares,
        isCreator,
        creatorCapShares: creatorMaxShares,
      }),
    [side, mode, cashBigInt, stockCashIn, stockSharesOut, myShares, isCreator, creatorMaxShares],
  );

  const maxAmountLabel = formatMaxAmount(side, mode, maxValue);
  const maxDisabled = maxValue === null || maxValue <= 0n;

  function applyMax() {
    if (maxValue === null || maxValue <= 0n) return;
    if (mode === 'cash') {
      // maxValue is cents → convert to dollars with 2 decimals for the UI.
      const dollars = Number(maxValue) / 100;
      setInput(dollars.toFixed(2));
    } else {
      setInput(maxValue.toString());
    }
  }

  const amountCents = useMemo(() => {
    if (mode !== 'cash') return null;
    const n = Number(input.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(n) || n <= 0) return null;
    return BigInt(Math.round(n * 100));
  }, [input, mode]);

  const sharesAmount = useMemo(() => {
    if (mode !== 'shares') return null;
    const n = Number(input.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(n) || n <= 0) return null;
    return BigInt(Math.floor(n));
  }, [input, mode]);

  // Phase 2.6 Fix 6: button must visibly disable for every "won't-go-through"
  // input state — empty, below the $1 minimum, or above the computed cap. The
  // server enforces these too, but if we let a user click submit on something
  // that's guaranteed to bounce, the lime button reads as a lie.
  const belowMin = mode === 'cash' && amountCents !== null && amountCents < 100n; // $1 = 100¢
  const exceedsMax =
    maxValue !== null &&
    maxValue > 0n &&
    ((mode === 'cash' && amountCents !== null && amountCents > maxValue) ||
      (mode === 'shares' && sharesAmount !== null && sharesAmount > maxValue));
  const submitDisabled =
    busy || belowMin || exceedsMax || (mode === 'cash' ? !amountCents : !sharesAmount);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitDisabled) return;
    setBusy(true);
    setError(null);
    setMaxSellableCents(null);
    try {
      const amount = mode === 'cash' ? amountCents : sharesAmount;
      if (amount == null) return;
      // Fresh idempotency key per submit attempt — Strict Mode double-fires
      // and rage-clicks both produce the same key within a render, so the
      // server dedupes via Trade.id.
      const idempotencyKey = crypto.randomUUID();
      const res =
        side === 'buy'
          ? await api.buyStock(detail.stock.id, {
              mode,
              amount: amount.toString(),
              idempotencyKey,
            })
          : await api.sellStock(detail.stock.id, {
              mode,
              amount: amount.toString(),
              idempotencyKey,
            });
      setLast(res);
      setInput('');
      if (res.winShareEligible && res.realizedPnlCents) {
        setWinModal({
          tradeId: res.trade.id,
          ticker: detail.stock.ticker,
          profitCents: BigInt(res.realizedPnlCents),
        });
      }
      // Phase 3.0: the WebSocket broadcast updates everyone (including the
      // trader) live, so we no longer need the server-component round-trip
      // from router.refresh(). The local reload below still runs to refresh
      // the user's cash balance + viewerHolding, which the broadcast doesn't
      // carry. The session delta anchor persists across this re-render
      // because useSessionStartPrice keys on stockId.
      await onTraded();
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.body as TradeErrorBody | null;
        if (body?.error === 'INSUFFICIENT_SELLABLE_VALUE' && body.maxSellableCents) {
          setMaxSellableCents(BigInt(body.maxSellableCents));
        }
        setError(friendlyTradeError(err.status, body));
      } else {
        setError('Something went wrong. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-5">
      {winModal ? (
        <WinShareModal
          tradeId={winModal.tradeId}
          ticker={winModal.ticker}
          profitCents={winModal.profitCents}
          onClose={() => setWinModal(null)}
        />
      ) : null}
      <div className="mb-3 grid grid-cols-2 overflow-hidden rounded-md border border-border">
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSide(s)}
            disabled={busy}
            className={`py-2 font-display text-sm uppercase tracking-wider transition-colors disabled:opacity-50 ${
              side === s
                ? s === 'buy'
                  ? 'bg-brand-up/20 text-brand-up'
                  : 'bg-brand-down/20 text-brand-down'
                : 'text-brand-textSecondary hover:bg-brand-surfaceElev'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="mb-3 grid grid-cols-2 gap-1 rounded-md bg-brand-surfaceElev p-1 font-mono text-xs">
        {(['cash', 'shares'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              setInput('');
              setError(null);
              setMaxSellableCents(null);
            }}
            disabled={busy}
            className={`rounded py-1.5 uppercase tracking-wider disabled:opacity-50 ${
              mode === m
                ? 'bg-brand-lime text-brand-midnight'
                : 'text-brand-textSecondary hover:text-brand-textPrimary'
            }`}
          >
            {m === 'cash' ? 'By dollars' : 'By shares'}
          </button>
        ))}
      </div>

      <form onSubmit={submit}>
        <div className="mb-3">
          <div className="mb-1 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            <span>{mode === 'cash' ? 'Amount in dollars' : 'Number of shares'}</span>
            <button
              type="button"
              onClick={applyMax}
              disabled={maxDisabled || busy}
              aria-label={
                maxDisabled
                  ? 'No maximum available'
                  : `Set maximum amount${maxAmountLabel ? `: ${maxAmountLabel}` : ''}`
              }
              className="group inline-flex items-center gap-1.5 rounded-full border border-border bg-transparent px-2 py-0.5 font-mono text-xs transition-colors duration-150 hover:border-brand-lime hover:bg-brand-surfaceElev disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent"
            >
              <span className="uppercase tracking-wider text-brand-textSecondary group-hover:text-brand-lime group-disabled:group-hover:text-brand-textSecondary">
                MAX
              </span>
              {maxAmountLabel ? (
                <span className="text-brand-textPrimary group-hover:text-brand-lime group-disabled:group-hover:text-brand-textPrimary">
                  {maxAmountLabel}
                </span>
              ) : null}
            </button>
          </div>
          <input
            type="text"
            inputMode={mode === 'cash' ? 'decimal' : 'numeric'}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={mode === 'cash' ? '50.00' : '1000'}
            disabled={busy}
            className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-lg text-brand-textPrimary focus:border-brand-lime focus:outline-none disabled:opacity-60"
          />
          <p className="mt-2 font-mono text-xs text-brand-textSecondary">
            Trading fee: 3% (1% with VIP). Minimum trade $1.00.
          </p>
        </div>

        <Button type="submit" size="lg" disabled={submitDisabled} className="w-full font-display">
          {busy
            ? 'Processing…'
            : side === 'buy'
              ? `Buy ${detail.stock.ticker}`
              : `Sell ${detail.stock.ticker}`}
        </Button>
        {error ? (
          <div className="mt-2 text-sm text-brand-down">
            <p>{error}</p>
            {maxSellableCents !== null ? (
              <button
                type="button"
                onClick={() => {
                  setMode('cash');
                  setInput((Number(maxSellableCents) / 100).toFixed(2));
                  setError(null);
                  setMaxSellableCents(null);
                }}
                className="mt-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary underline hover:text-brand-textPrimary"
              >
                Sell max instead ({formatDollars(maxSellableCents.toString())})
              </button>
            ) : null}
          </div>
        ) : null}
        {last ? (
          <p className="mt-3 font-mono text-xs text-brand-textSecondary">
            {last.trade.type === 'BUY' ? 'Bought' : 'Sold'} {last.trade.shares} share
            {BigInt(last.trade.shares) === 1n ? '' : 's'} · fee {formatDollars(last.trade.feeCents)}{' '}
            · balance <span className="text-brand-lime">{formatDollars(last.balanceCents)}</span>
            {last.graduated ? ' · 🎉 LISTED' : ''}
          </p>
        ) : null}
      </form>

      {myHolding ? (
        <div className="mt-4 rounded-md border border-border bg-brand-surfaceElev p-3 font-mono text-xs text-brand-textSecondary">
          <div className="mb-1">Your position</div>
          <div className="text-brand-textPrimary">{myHolding.shares} shares</div>
          <div className="inline-flex items-center gap-1">
            <span>Avg cost {formatPrice(myHolding.avgCostCentiCents)}/share</span>
            <InfoTooltip content="The average price you paid per share you still hold." />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * MAX value the user could submit in the current side+mode. Returns BigInt
 * cents for `cash` modes and BigInt shares for `shares` modes. Null means
 * "no input applies" (e.g. nothing to sell).
 */
function computeMax(args: {
  side: 'buy' | 'sell';
  mode: TradeMode;
  cashBalanceCents: bigint;
  cashIn: bigint;
  sharesOut: bigint;
  myShares: bigint;
  isCreator: boolean;
  /** Total creator cap in absolute shares — viewer is creator if non-null. */
  creatorCapShares: bigint | null;
}): bigint | null {
  const { side, mode, cashBalanceCents, cashIn, sharesOut, myShares, isCreator, creatorCapShares } =
    args;
  if (side === 'buy') {
    // Buy/by-dollars: the user's full cash balance, optionally capped by the
    // additional cash needed to push a creator from current shares to the cap.
    if (mode === 'cash') {
      if (cashBalanceCents <= 0n) return 0n;
      if (isCreator && creatorCapShares !== null) {
        const remainingRoom = creatorCapShares - myShares;
        if (remainingRoom <= 0n) return 0n;
        const cashToCap = cashForBuyShares(cashIn, sharesOut, remainingRoom);
        return cashBalanceCents < cashToCap ? cashBalanceCents : cashToCap;
      }
      return cashBalanceCents;
    }
    // Buy/by-shares: max shares the cash balance can buy, net of fee.
    if (cashBalanceCents <= 0n) return 0n;
    // amount ≈ cash + ceil(cash * bps / 10000) → cash budget for the curve.
    const cashForCurve = (cashBalanceCents * 10_000n) / (10_000n + FEE_BPS);
    let candidate = sharesForCash(cashIn, sharesOut, cashForCurve);
    if (isCreator && creatorCapShares !== null) {
      const remainingRoom = creatorCapShares - myShares;
      if (remainingRoom <= 0n) return 0n;
      if (candidate > remainingRoom) candidate = remainingRoom;
    }
    return candidate;
  }
  // SELL side
  if (myShares <= 0n) return 0n;
  if (mode === 'shares') return myShares;
  // Sell/by-dollars: the post-fee net cash from selling the entire position.
  const gross = cashForShares(cashIn, sharesOut, myShares);
  const fee = feeOnGross(gross);
  const net = gross - fee;
  return net > 0n ? net : 0n;
}

/**
 * Just the amount portion of the MAX pill — the "MAX" label itself is a
 * separate span so the two halves can adopt different colors at rest and
 * shift together to lime on hover (Phase 2.6 Fix 4 styling).
 *
 * Returns the empty string when there's nothing to display (sell side with
 * zero shares) so the caller can skip rendering the amount span.
 */
function formatMaxAmount(side: 'buy' | 'sell', mode: TradeMode, max: bigint | null): string {
  if (max === null || max === 0n) {
    return side === 'sell' ? '0' : '';
  }
  if (mode === 'cash') {
    return formatDollars(max.toString(), { compact: true });
  }
  return max.toString();
}

/**
 * Tracks the price baseline for the Δ tracking indicator on a stock.
 *
 * Phase 2.5.1 Fix 3: anchor persists across page reloads via localStorage so
 * users don't see "0.00%" every time they refresh. Anchor is keyed by
 * stockId, lazily captured on first observation, and evicted LRU-style once
 * we exceed 50 stored stocks. The hook also exposes a `reset()` callback so
 * users can re-anchor to the current price on demand (the spec wants an
 * explicit escape hatch).
 *
 * Cap is intentionally loose: 50 stocks fits comfortably under any
 * localStorage quota and covers heavy browsing sessions without unbounded
 * growth.
 */
const SESSION_ANCHOR_STORAGE_KEY = 'stockwars:sessionAnchors:v1';
const SESSION_ANCHOR_LIMIT = 50;

type StoredAnchor = { price: string; lastSeen: number };
type StoredAnchorMap = Record<string, StoredAnchor>;

function readAnchors(): StoredAnchorMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SESSION_ANCHOR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') return parsed as StoredAnchorMap;
    return {};
  } catch {
    return {};
  }
}

function writeAnchors(map: StoredAnchorMap): void {
  if (typeof window === 'undefined') return;
  try {
    // LRU evict: keep the most recently seen 50 entries, drop the rest.
    const entries = Object.entries(map);
    if (entries.length > SESSION_ANCHOR_LIMIT) {
      entries.sort((a, b) => b[1].lastSeen - a[1].lastSeen);
      const trimmed = Object.fromEntries(entries.slice(0, SESSION_ANCHOR_LIMIT));
      window.localStorage.setItem(SESSION_ANCHOR_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(SESSION_ANCHOR_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Storage quota / disabled cookies — silently fall back to in-memory
    // behavior. The user just loses persistence across reloads, which is
    // the same degraded behavior we had before the fix.
  }
}

type SessionAnchor = { stockId: string; price: bigint };

function useSessionStartPrice(
  stockId: string,
  currentPriceCentiCents: string,
): { price: bigint; reset: () => void } {
  // Tick state: bump on reset so the component re-renders with the new anchor.
  const [tick, setTick] = useState(0);
  const ref = useRef<SessionAnchor | null>(null);

  if (!ref.current || ref.current.stockId !== stockId) {
    if (stockId) {
      const map = readAnchors();
      const stored = map[stockId];
      if (stored?.price) {
        ref.current = { stockId, price: BigInt(stored.price) };
        // Bump lastSeen so this entry doesn't get evicted next.
        map[stockId] = { price: stored.price, lastSeen: Date.now() };
        writeAnchors(map);
      } else {
        ref.current = { stockId, price: BigInt(currentPriceCentiCents) };
        map[stockId] = { price: currentPriceCentiCents, lastSeen: Date.now() };
        writeAnchors(map);
      }
    } else {
      // Sentinel state during loading — fall back to current value, no persistence.
      ref.current = { stockId, price: BigInt(currentPriceCentiCents) };
    }
  }

  const reset = () => {
    if (!stockId) return;
    const map = readAnchors();
    delete map[stockId];
    writeAnchors(map);
    ref.current = { stockId, price: BigInt(currentPriceCentiCents) };
    // Persist the new anchor so subsequent reloads see it.
    const next = readAnchors();
    next[stockId] = { price: currentPriceCentiCents, lastSeen: Date.now() };
    writeAnchors(next);
    setTick((t) => t + 1);
  };

  // Reference `tick` so React's exhaustive-deps lint doesn't warn even
  // though we read ref.current directly (the tick triggers the re-render).
  void tick;

  return { price: ref.current.price, reset };
}

/**
 * Δ tracking indicator. Sub-penny precision (4 decimals) for small moves,
 * 2 decimals once the change crosses 1%. Color rules match the 24h
 * ChangeBadge: lime up, red down, gray on exact zero. Includes a small
 * "reset" affordance so users can re-anchor on demand — without it the
 * persisted baseline would feel sticky on stocks they're done watching.
 */
function SessionDelta({
  startPriceCentiCents,
  currentPriceCentiCents,
  onReset,
}: {
  startPriceCentiCents: bigint;
  currentPriceCentiCents: string;
  onReset: () => void;
}) {
  const current = BigInt(currentPriceCentiCents);
  if (startPriceCentiCents <= 0n) return null;
  const deltaScaled = ((current - startPriceCentiCents) * 1_000_000n) / startPriceCentiCents;
  const pct = Number(deltaScaled) / 10_000;
  const cls = pct > 0 ? 'text-brand-up' : pct < 0 ? 'text-brand-down' : 'text-brand-textSecondary';
  const sign = pct > 0 ? '+' : '';
  const decimals = Math.abs(pct) >= 1 ? 2 : 4;
  return (
    <div className="flex items-center justify-end gap-2 font-mono text-xs">
      <span className={cls}>
        Δ {sign}
        {pct.toFixed(decimals)}% · tracking
      </span>
      <button
        type="button"
        onClick={onReset}
        className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
        aria-label="Reset tracking baseline to current price"
      >
        reset
      </button>
    </div>
  );
}
