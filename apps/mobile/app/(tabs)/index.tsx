import { StyleSheet, Text, View } from 'react-native';
import { BalancePill } from '../../src/components/BalancePill';
import { Screen } from '../../src/components/Screen';
import { colors, spacing } from '../../src/lib/theme';

export default function HomeTab() {
  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.brand}>
          <Text style={styles.wordmark}>STOCK</Text>
          <Text style={[styles.wordmark, styles.accent]}>WARS</Text>
        </View>
        <BalancePill />
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>The market opens soon.</Text>
        <Text style={styles.copy}>
          Trending stocks, top movers, and your watchlist will live here. For now, head over to
          Discover or wait for the next drop.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing['2xl'],
  },
  brand: { flexDirection: 'row', gap: spacing.xs },
  wordmark: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 2,
  },
  accent: { color: colors.primary },
  body: { flex: 1, justifyContent: 'center', gap: spacing.md },
  title: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '700',
  },
  copy: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
