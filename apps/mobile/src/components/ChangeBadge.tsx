import { StyleSheet, Text, type TextStyle } from 'react-native';
import { colors } from '../lib/theme';

type Props = {
  /** Basis points of price change (e.g. 250 = +2.50%). Negative is a
   *  loss. `0` renders the muted "flat" label. */
  bps?: number;
  /** Alternative: pre-computed percent (already divided by 100). */
  pct?: number;
  /** Window label appended after the % — `24h`, `since launch`, etc. */
  window?: string;
  size?: 'sm' | 'md';
};

/**
 * Mobile port of web's ChangeBadge: lime for positive, red for
 * negative, gray neutral copy for zero (so `+0.00%` doesn't read as
 * a "win"). Used in StockCard, stock detail hero, and the holdings
 * row in Portfolio.
 */
export function ChangeBadge({ bps, pct, window, size = 'sm' }: Props) {
  const valuePct = pct ?? (bps !== undefined ? bps / 100 : 0);
  const big = size === 'md';
  if (bps === 0 && pct === undefined) {
    return (
      <Text style={[styles.flat, big ? styles.flatBig : null]}>
        {window === '24h' ? 'flat 24h' : 'no 24h move yet'}
      </Text>
    );
  }
  const positive = valuePct > 0;
  const negative = valuePct < 0;
  const sign = positive ? '+' : negative ? '-' : '';
  const absPct = Math.abs(valuePct);
  const cls: TextStyle = positive
    ? { color: colors.success }
    : negative
      ? { color: colors.danger }
      : { color: colors.textSecondary };
  return (
    <Text style={[styles.value, big ? styles.valueBig : null, cls]}>
      {sign}
      {absPct.toFixed(2)}%{window ? ` · ${window}` : ''}
    </Text>
  );
}

const styles = StyleSheet.create({
  value: {
    fontFamily: 'Menlo',
    fontSize: 13,
    fontWeight: '600',
  },
  valueBig: { fontSize: 16 },
  flat: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.textSecondary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  flatBig: { fontSize: 12 },
});
