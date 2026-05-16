import { formatDollars } from '@stockwars/api-client';
import { StyleSheet, Text, View } from 'react-native';
import { useSession } from '../lib/session';
import { colors, radius, spacing } from '../lib/theme';

// Lime monospace balance pill, used in the home header and anywhere
// the user's own cash needs to be glanceable. Reads from
// SessionProvider so it stays in sync without prop drilling.
export function BalancePill() {
  const { state } = useSession();
  const value = state.kind === 'ready' ? formatDollars(state.user.cashBalance) : '$—';
  return (
    <View style={styles.pill}>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  value: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 14,
    fontWeight: '700',
  },
});
