import { Pressable, StyleSheet, Text, View } from 'react-native';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing } from '../lib/theme';

export type SegmentedOption<T extends string> = {
  key: T;
  label: string;
};

type Props<T extends string> = {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  /** When true, render with neutral chrome (used inside the buy/sell
   *  trade panel mode toggle). Default is the bordered tab strip used
   *  for higher-level navigation (Boards). */
  variant?: 'bordered' | 'pill';
  /** Buy/Sell mode: tint the active segment green (buy) or red
   *  (sell) — same affordance the web trade panel uses. */
  side?: 'buy' | 'sell';
};

/**
 * Segmented control. Two visual modes:
 *  - `bordered`: divided strip with a border around the group (Boards
 *    page top tabs, sub-controls).
 *  - `pill`: filled pill background with the active option as a solid
 *    inset (used in the trade panel for cash / shares).
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  variant = 'bordered',
  side,
}: Props<T>) {
  if (variant === 'pill') {
    return (
      <View style={styles.pillGroup}>
        {options.map((opt) => {
          const active = opt.key === value;
          return (
            <Pressable
              key={opt.key}
              onPress={() => {
                if (opt.key !== value) haptics.selection();
                onChange(opt.key);
              }}
              style={[styles.pillBtn, active ? styles.pillActive : null]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.pillLabel, active ? styles.pillLabelActive : null]}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View style={styles.borderedGroup}>
      {options.map((opt, idx) => {
        const active = opt.key === value;
        const last = idx === options.length - 1;
        const activeStyle = active
          ? side === 'buy'
            ? styles.activeBuy
            : side === 'sell'
              ? styles.activeSell
              : styles.activeNeutral
          : null;
        return (
          <Pressable
            key={opt.key}
            onPress={() => {
              if (opt.key !== value) haptics.selection();
              onChange(opt.key);
            }}
            style={[styles.borderedBtn, !last ? styles.borderedDivider : null, activeStyle]}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.borderedLabel, active ? styles.borderedLabelActive : null]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  borderedGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  borderedBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  borderedDivider: { borderRightWidth: 1, borderRightColor: colors.border },
  borderedLabel: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '600',
  },
  borderedLabelActive: { color: colors.background, fontWeight: '700' },
  activeNeutral: { backgroundColor: colors.primary },
  activeBuy: { backgroundColor: colors.success },
  activeSell: { backgroundColor: colors.danger },

  pillGroup: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElev,
    padding: 4,
    borderRadius: radius.sm,
    gap: 4,
  },
  pillBtn: {
    flex: 1,
    minHeight: 36,
    borderRadius: radius.sm - 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  pillActive: { backgroundColor: colors.primary },
  pillLabel: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '600',
  },
  pillLabelActive: { color: colors.background, fontWeight: '700' },
});
