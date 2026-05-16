import type { MonthlyStockUsage } from '@stockwars/api-client';
import { StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';

type Props = {
  usage: MonthlyStockUsage;
};

/**
 * Mobile port of web's MonthlyStockUsageBar. Shows X / N stocks used
 * this UTC month with a lime fill bar. Bar caps at 100% — if a future
 * VIP upgrade ever pushes someone past their cap during a partial
 * month, the bar still reads cleanly.
 */
export function MonthlyStocksBar({ usage }: Props) {
  const pct = usage.limit > 0 ? Math.min(100, (usage.used / usage.limit) * 100) : 0;
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.label}>Stocks this month</Text>
        <Text style={styles.count}>
          {usage.used} <Text style={styles.countDim}>/ {usage.limit}</Text>
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  count: { fontFamily: 'Menlo', fontSize: 13, color: colors.textPrimary, fontWeight: '700' },
  countDim: { color: colors.textSecondary, fontWeight: '500' },
  track: {
    height: 6,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.surfaceElev, 1),
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: colors.primary },
});
