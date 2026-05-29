import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';

export type AmountChoice = number | 'all';

/**
 * Compact chip-row picker for "how many rows to render" on capped
 * admin lists. Keeps the section short by default but lets the
 * admin pull all rows in-line without paging to a different page.
 */
export function AmountSelector({
  value,
  onChange,
  options,
  total,
}: {
  value: AmountChoice;
  onChange: (next: AmountChoice) => void;
  options: ReadonlyArray<AmountChoice>;
  total?: number;
}) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>Show</Text>
      <View style={styles.chips}>
        {options.map((opt) => {
          const active = value === opt;
          const label = opt === 'all' ? 'All' : String(opt);
          // Skip a numeric option that's larger than the total —
          // there's no point offering "8" when only 3 rows exist.
          if (typeof opt === 'number' && total !== undefined && opt >= total) return null;
          return (
            <Pressable
              key={String(opt)}
              onPress={() => onChange(opt)}
              style={({ pressed }) => [
                styles.chip,
                active ? styles.chipActive : null,
                pressed ? styles.chipPressed : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Show ${label}`}
            >
              <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  chips: { flexDirection: 'row', gap: 6 },
  chip: {
    minWidth: 32,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: withAlpha(colors.primary, 0.15),
    borderColor: colors.primary,
  },
  chipPressed: { opacity: 0.85 },
  chipText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  chipTextActive: { color: colors.primary },
});
