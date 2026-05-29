import {
  ApiError,
  type HoldingDTO,
  type StockDetailResponse,
  type TradeMode,
  type TradeResponse,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { TRADING_FEE_PCT, cashForBuyShares, cashForShares, sharesForCash } from '@stockwars/config';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing } from '../lib/theme';
import { Segmented } from './Segmented';
import { StockWarsDots } from './StockWarsDots';

const FEE_BPS = BigInt(Math.round(TRADING_FEE_PCT * 10_000));

function feeOnGross(gross: bigint): bigint {
  if (gross <= 0n) return 0n;
  return (gross * FEE_BPS + 9_999n) / 10_000n;
}

function friendlyTradeError(
  status: number,
  body: { error?: string; message?: string; haveCents?: string; maxSellableCents?: string } | null,
): string {
  switch (body?.error) {
    case 'insufficient_balance':
      return body.haveCents
        ? `Not enough cash. You have ${formatDollars(body.haveCents)} available.`
        : 'Not enough cash.';
    case 'INSUFFICIENT_SELLABLE_VALUE':
      return body.maxSellableCents
        ? `You can only sell up to ${formatDollars(body.maxSellableCents)} right now.`
        : (body.message ?? "You can't sell that much right now.");
    case 'min_trade_below':
      return 'Minimum trade is $1.00.';
    case 'insufficient_holding':
      return "You don't have enough shares to sell that.";
    case 'stock_not_tradable':
      return 'This stock is not currently tradable.';
    case 'invalid_body':
      return 'Enter a valid amount.';
    default:
      if (status >= 500) return 'Something went wrong. Try again.';
      if (status === 429) return 'Slow down — too many trades in a short window.';
      return body?.message ?? 'Trade failed. Try again.';
  }
}

function computeMax(args: {
  side: 'buy' | 'sell';
  mode: TradeMode;
  cashBalanceCents: bigint;
  cashIn: bigint;
  sharesOut: bigint;
  myShares: bigint;
}): bigint {
  const { side, mode, cashBalanceCents, cashIn, sharesOut, myShares } = args;
  if (side === 'buy') {
    if (mode === 'cash') return cashBalanceCents > 0n ? cashBalanceCents : 0n;
    if (cashBalanceCents <= 0n) return 0n;
    const cashForCurve = (cashBalanceCents * 10_000n) / (10_000n + FEE_BPS);
    return sharesForCash(cashIn, sharesOut, cashForCurve);
  }
  if (myShares <= 0n) return 0n;
  if (mode === 'shares') return myShares;
  const gross = cashForShares(cashIn, sharesOut, myShares);
  const fee = feeOnGross(gross);
  const net = gross - fee;
  return net > 0n ? net : 0n;
}

type Props = {
  detail: StockDetailResponse;
  cashBalanceCents: string;
  onTraded: () => Promise<void> | void;
};

/**
 * Mobile trade panel. Mirrors the web TradePanel state machine —
 * buy/sell side toggle, cash/shares mode toggle, MAX precompute,
 * idempotency-keyed buy/sell calls, friendly error mapping. Skipped
 * (vs web): optimistic cash-delta patch into the session (the
 * mobile session reload after `onTraded` is fast enough for the
 * sub-second window not to matter visibly here yet), and the
 * trade-win share modal (Phase 5 polish on web).
 */
export function TradePanel({ detail, cashBalanceCents, onTraded }: Props) {
  const api = useApi();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [mode, setMode] = useState<TradeMode>('cash');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<TradeResponse | null>(null);

  const myHolding: HoldingDTO | null = last?.holding ?? detail.viewerHolding;
  const cashBigInt = BigInt(cashBalanceCents);
  const stockCashIn = BigInt(detail.stock.cashIn);
  const stockSharesOut = BigInt(detail.stock.sharesOut);
  const myShares = myHolding ? BigInt(myHolding.shares) : 0n;

  const maxValue = useMemo(
    () =>
      computeMax({
        side,
        mode,
        cashBalanceCents: cashBigInt,
        cashIn: stockCashIn,
        sharesOut: stockSharesOut,
        myShares,
      }),
    [side, mode, cashBigInt, stockCashIn, stockSharesOut, myShares],
  );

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

  const belowMin = mode === 'cash' && amountCents !== null && amountCents < 100n;
  const exceedsMax =
    maxValue > 0n &&
    ((mode === 'cash' && amountCents !== null && amountCents > maxValue) ||
      (mode === 'shares' && sharesAmount !== null && sharesAmount > maxValue));
  const submitDisabled =
    busy || belowMin || exceedsMax || (mode === 'cash' ? !amountCents : !sharesAmount);

  function applyPct(pct: number) {
    if (maxValue <= 0n) return;
    if (mode === 'cash') {
      const dollars = (Number(maxValue) / 100) * pct;
      setInput(dollars.toFixed(2));
    } else {
      const shares = Math.floor(Number(maxValue) * pct);
      setInput(shares.toString());
    }
  }

  // Predicted quote — shares received for cash-mode buy, fee cents.
  const quote = useMemo(() => {
    if (side === 'buy' && mode === 'cash' && amountCents) {
      // Net cash after fee → curve buy.
      const cashForCurve = (amountCents * 10_000n) / (10_000n + FEE_BPS);
      const fee = amountCents - cashForCurve;
      const shares = sharesForCash(stockCashIn, stockSharesOut, cashForCurve);
      return { shares, fee, label: 'You receive' };
    }
    if (side === 'buy' && mode === 'shares' && sharesAmount) {
      const cash = cashForBuyShares(stockCashIn, stockSharesOut, sharesAmount);
      const fee = feeOnGross(cash);
      return { shares: sharesAmount, fee, totalCents: cash + fee, label: 'Total cost' };
    }
    if (side === 'sell' && mode === 'shares' && sharesAmount) {
      const gross = cashForShares(stockCashIn, stockSharesOut, sharesAmount);
      const fee = feeOnGross(gross);
      const net = gross - fee;
      return { shares: sharesAmount, fee, totalCents: net, label: 'You receive' };
    }
    return null;
  }, [side, mode, amountCents, sharesAmount, stockCashIn, stockSharesOut]);

  async function submit() {
    if (submitDisabled) return;
    const amount = mode === 'cash' ? amountCents : sharesAmount;
    if (amount === null || amount === undefined) return;
    setBusy(true);
    setError(null);
    try {
      const idempotencyKey = generateUuid();
      const fn = side === 'buy' ? api.buyStock.bind(api) : api.sellStock.bind(api);
      const res = await fn(detail.stock.id, {
        mode,
        amount: amount.toString(),
        idempotencyKey,
      });
      setLast(res);
      setInput('');
      // Heavy "thunk" haptic when a trade fills — biggest, most
      // earned-feeling pulse in the app. Mirrors a real trading
      // terminal's confirmation tactile cue.
      haptics.heavy();
      await onTraded();
    } catch (err) {
      haptics.error();
      if (err instanceof ApiError) {
        const body = err.body as {
          error?: string;
          message?: string;
          haveCents?: string;
          maxSellableCents?: string;
        } | null;
        setError(friendlyTradeError(err.status, body));
      } else {
        setError('Something went wrong. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Segmented
        options={[
          { key: 'buy', label: 'Buy' },
          { key: 'sell', label: 'Sell' },
        ]}
        value={side}
        onChange={(s) => {
          setSide(s);
          setInput('');
          setError(null);
        }}
        side={side}
      />

      <View style={{ marginTop: spacing.md }}>
        <Segmented
          variant="pill"
          options={[
            { key: 'cash', label: 'By dollars' },
            { key: 'shares', label: 'By shares' },
          ]}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setInput('');
            setError(null);
          }}
        />
      </View>

      <View style={styles.amountBlock}>
        <View style={styles.amountLabelRow}>
          <Text style={styles.dim}>
            {mode === 'cash' ? 'Amount in dollars' : 'Number of shares'}
          </Text>
          <Text style={styles.dim}>
            MAX{' '}
            {mode === 'cash'
              ? formatDollars(maxValue.toString(), { compact: true })
              : maxValue.toString()}
          </Text>
        </View>
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={mode === 'cash' ? '50.00' : '1000'}
          placeholderTextColor={colors.textSecondary}
          keyboardType={mode === 'cash' ? 'decimal-pad' : 'number-pad'}
          style={styles.input}
        />
        <View style={styles.quickRow}>
          {[
            { label: '25%', value: 0.25 },
            { label: '50%', value: 0.5 },
            { label: '100%', value: 1 },
          ].map((q) => (
            <Pressable
              key={q.label}
              onPress={() => applyPct(q.value)}
              style={({ pressed }) => [styles.quickBtn, pressed ? styles.quickBtnPressed : null]}
              accessibilityRole="button"
            >
              <Text style={styles.quickBtnText}>{q.label}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.feeLine}>Trading fee 3% (1% with VIP) · minimum trade $1.00</Text>
      </View>

      {quote ? (
        <View style={styles.quoteBlock}>
          <View style={styles.quoteRow}>
            <Text style={styles.quoteLabel}>{quote.label}</Text>
            <Text style={styles.quoteValue}>
              {quote.shares !== undefined && quote.totalCents === undefined
                ? `${quote.shares.toString()} shares`
                : quote.totalCents !== undefined
                  ? formatDollars(quote.totalCents.toString())
                  : ''}
            </Text>
          </View>
          <View style={styles.quoteRow}>
            <Text style={styles.quoteLabel}>Fee</Text>
            <Text style={styles.quoteValueMuted}>{formatDollars(quote.fee.toString())}</Text>
          </View>
        </View>
      ) : null}

      <Pressable
        onPress={submit}
        disabled={submitDisabled}
        style={({ pressed }) => [
          styles.cta,
          side === 'buy' ? styles.ctaBuy : styles.ctaSell,
          submitDisabled ? styles.ctaDisabled : null,
          pressed && !submitDisabled ? styles.ctaPressed : null,
        ]}
      >
        {busy ? (
          <StockWarsDots size="md" />
        ) : (
          <Text style={styles.ctaText}>
            {side === 'buy' ? `Buy $${detail.stock.ticker}` : `Sell $${detail.stock.ticker}`}
          </Text>
        )}
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {last ? (
        <Text style={styles.lastTrade}>
          {last.trade.type === 'BUY' ? 'Bought' : 'Sold'} {last.trade.shares} share
          {BigInt(last.trade.shares) === 1n ? '' : 's'} · fee {formatDollars(last.trade.feeCents)} ·
          balance <Text style={styles.lastBalance}>{formatDollars(last.balanceCents)}</Text>
          {last.graduated ? ' · 🎉 LISTED' : ''}
        </Text>
      ) : null}

      {myHolding ? (
        <View style={styles.position}>
          <Text style={styles.dim}>Your position</Text>
          <Text style={styles.positionShares}>{myHolding.shares} shares</Text>
          <Text style={styles.positionAvg}>
            Avg cost {formatPrice(myHolding.avgCostCentiCents)}/share
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** crypto.randomUUID() exists in modern Hermes, but fall back to a
 *  best-effort time + random hash for older RN runtimes. The server
 *  dedupes via the value, not its entropy properties. */
function generateUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return (crypto as { randomUUID(): string }).randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },

  amountBlock: { gap: spacing.sm },
  amountLabelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  input: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    color: colors.textPrimary,
    fontFamily: 'Menlo',
    fontSize: 22,
  },
  quickRow: { flexDirection: 'row', gap: spacing.xs },
  quickBtn: {
    flex: 1,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
    alignItems: 'center',
  },
  quickBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  quickBtnText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  feeLine: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },

  quoteBlock: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
  },
  quoteRow: { flexDirection: 'row', justifyContent: 'space-between' },
  quoteLabel: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
  quoteValue: { fontFamily: 'Menlo', fontSize: 13, color: colors.textPrimary, fontWeight: '600' },
  quoteValueMuted: { fontFamily: 'Menlo', fontSize: 13, color: colors.textSecondary },

  cta: {
    minHeight: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  ctaBuy: { backgroundColor: colors.primary },
  ctaSell: { backgroundColor: colors.danger },
  ctaDisabled: { opacity: 0.45 },
  ctaPressed: { transform: [{ scale: 0.985 }] },
  ctaText: { color: colors.background, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },

  error: { color: colors.danger, fontSize: 13 },
  lastTrade: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  lastBalance: { color: colors.primary },

  position: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElev,
    padding: spacing.md,
  },
  positionShares: { color: colors.textPrimary, fontFamily: 'Menlo', fontSize: 14, marginTop: 2 },
  positionAvg: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
});
