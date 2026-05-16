import { formatDollars } from '@stockwars/api-client';
import { StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { useSession } from '../lib/session';
import { colors, radius, spacing } from '../lib/theme';

type Props = {
  /** Pass false for the long form `$10,000.00` (used in tight tile
   *  layouts that still want full precision). Default is the
   *  abbreviated compact form for header chrome. */
  compact?: boolean;
};

/**
 * Lime-bordered balance pill, used in the Header's right-side cluster.
 * Reads `cashBalance` from SessionProvider so it stays in lockstep
 * with the user's actual cash without prop drilling.
 *
 * Compact mode mirrors the web header: `$517.5K`, `$1.2M`. The full
 * `$X,XXX.XX` form is available for places that have the width and
 * want precision.
 */
export function BalancePill({ compact = true }: Props) {
  const { state } = useSession();
  const value =
    state.kind === 'ready'
      ? formatDollars(
          state.user.cashBalance,
          compact ? { compact: true, compactThreshold: 1_000 } : {},
        )
      : '$—';
  return (
    <View style={styles.pill}>
      <Text style={styles.value} accessibilityLabel={`Cash balance ${value}`}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.08),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.5),
  },
  value: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
