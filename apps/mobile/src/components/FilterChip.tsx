import type { LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, Text } from 'react-native';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing } from '../lib/theme';

type Props = {
  label: string;
  icon: LucideIcon;
  active: boolean;
  onPress: () => void;
};

/**
 * Rounded pill chip used in the Markets filter row. Mirrors web's
 * filter-chips.tsx — active = lime fill on midnight text, inactive =
 * lime outline on textPrimary. Lucide icons render at 14px / strokeWidth
 * 2.25 so the icon weight stays consistent with the web rail.
 */
export function FilterChip({ label, icon: Icon, active, onPress }: Props) {
  return (
    <Pressable
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.base,
        active ? styles.active : styles.inactive,
        pressed && !active ? styles.pressed : null,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Icon color={active ? colors.background : colors.primary} size={14} strokeWidth={2.25} />
      <Text style={[styles.label, active ? styles.labelActive : styles.labelInactive]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  active: { backgroundColor: colors.primary, borderColor: colors.primary },
  inactive: {
    backgroundColor: 'transparent',
    borderColor: withAlpha(colors.primary, 0.4),
  },
  pressed: { backgroundColor: withAlpha(colors.primary, 0.12) },
  label: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  labelActive: { color: colors.background },
  labelInactive: { color: colors.textPrimary },
});
