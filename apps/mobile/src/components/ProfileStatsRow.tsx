import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../lib/theme';

export type StatCell = {
  label: string;
  value: string;
  accent?: 'up' | 'down' | 'lime' | 'default';
};

type Props = {
  cells: StatCell[];
};

/**
 * Three-up stat row used on profile screens — matches the web's
 * `P&L this week / Stocks created / Trades made` divider row sitting
 * directly under the big net-worth number. Cell `accent` colors the
 * value to match the web's `text-brand-up` / `text-brand-down` rules.
 */
export function ProfileStatsRow({ cells }: Props) {
  return (
    <View style={styles.row}>
      {cells.map((cell, idx) => (
        <View
          key={cell.label}
          style={[styles.cell, idx !== cells.length - 1 ? styles.cellDivider : null]}
        >
          <Text style={styles.label}>{cell.label}</Text>
          <Text style={[styles.value, colorFor(cell.accent)]} numberOfLines={1}>
            {cell.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

function colorFor(accent: StatCell['accent']) {
  if (accent === 'up') return { color: colors.success };
  if (accent === 'down') return { color: colors.danger };
  if (accent === 'lime') return { color: colors.primary };
  return { color: colors.textPrimary };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  cell: { flex: 1, paddingVertical: spacing.md, paddingHorizontal: spacing.md, gap: spacing.xs },
  cellDivider: { borderRightWidth: 1, borderRightColor: colors.border },
  label: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  value: { fontSize: 18, fontWeight: '700' },
});
