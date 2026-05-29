import { type PortfolioResponse, formatDollars, formatPrice } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { DailyRewardCard } from '../../src/components/DailyRewardCard';
import { Header } from '../../src/components/Header';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { StockImage } from '../../src/components/StockImage';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { usePortfolio } from '../../src/lib/use-portfolio';

/**
 * Portfolio tab. Top tile is a hero net-worth card (cash + holdings
 * value, big lime compact dollars). Below: a holdings list — each row
 * is the stock's image, name, ticker, share count, market value, and
 * unrealized P&L colored green/red.
 *
 * Empty state nudges to /markets — same copy beat as web.
 */
export default function PortfolioTab() {
  const router = useRouter();
  const { state, refresh } = usePortfolio();
  const session = useSession();
  const [refreshing, setRefreshing] = useState(false);
  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([refresh(), session.reload()]);
    } finally {
      setRefreshing(false);
    }
  }

  if (state.kind === 'loading') {
    return <OrbitLoaderScreen />;
  }
  if (state.kind === 'error') {
    return (
      <View style={styles.root}>
        <Header title="Portfolio" />
        <View style={styles.center}>
          <Text style={styles.errorText}>{state.message}</Text>
          <Pressable onPress={() => void refresh()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { portfolio } = state;
  return (
    <View style={styles.root}>
      <Header title="Portfolio" />
      <FlatList
        data={portfolio.holdings}
        keyExtractor={(h) => h.holding.id}
        ListHeaderComponent={
          <View>
            <Text style={styles.h1}>Your portfolio</Text>
            <NetWorthCard portfolio={portfolio} />
            {session.state.kind === 'ready' ? (
              <View style={styles.dailyWrap}>
                <DailyRewardCard
                  initialStreakDays={session.state.user.streakDays}
                  initialLastClaimAt={session.state.user.lastDailyClaimAt}
                  onClaimed={() => {
                    void refresh();
                    void session.reload();
                  }}
                />
              </View>
            ) : null}
            <View style={styles.holdingsHeader}>
              <Text style={styles.holdingsTitle}>Your holdings</Text>
              <Text style={styles.holdingsCount}>
                {portfolio.holdings.length} position{portfolio.holdings.length === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <HoldingRow
            entry={item}
            onPress={() => router.push(`/s/${encodeURIComponent(item.stock.ticker)}`)}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No holdings yet.</Text>
            <Text style={styles.emptyCopy}>
              Tap Markets to find your first trade, or Create to launch one.
            </Text>
            <Pressable onPress={() => router.push('/(tabs)')} style={styles.emptyBtn}>
              <Text style={styles.emptyBtnText}>Browse stocks</Text>
            </Pressable>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      />
    </View>
  );
}

function NetWorthCard({ portfolio }: { portfolio: PortfolioResponse }) {
  return (
    <View style={styles.heroCard}>
      <Text style={styles.dim}>Net worth</Text>
      <Text
        style={styles.heroValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityLabel={`Net worth ${formatDollars(portfolio.netWorthCents)}`}
      >
        {formatDollars(portfolio.netWorthCents, { compact: true, compactThreshold: 1_000 })}
      </Text>
      <View style={styles.heroBreakdown}>
        <Text style={styles.breakdownText}>
          cash {formatDollars(portfolio.cashBalanceCents, { compact: true })} ·
        </Text>
        <Text style={styles.breakdownText}>
          {' '}
          holdings {formatDollars(portfolio.holdingsValueCents, { compact: true })}
        </Text>
      </View>
    </View>
  );
}

function HoldingRow({
  entry,
  onPress,
}: {
  entry: PortfolioResponse['holdings'][number];
  onPress: () => void;
}) {
  const unrealized = BigInt(entry.unrealizedCents);
  const positive = unrealized >= 0n;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.holdingRow, pressed ? styles.holdingRowPressed : null]}
    >
      <StockImage
        ticker={entry.stock.ticker}
        customImageUrl={entry.stock.customImageUrl}
        customColorPrimary={entry.stock.customColorPrimary}
        customColorAccent={entry.stock.customColorAccent}
        size={44}
      />
      <View style={styles.holdingNameCol}>
        <Text style={styles.holdingName} numberOfLines={1}>
          {entry.stock.displayName}
        </Text>
        <Text style={styles.holdingSub} numberOfLines={1}>
          ${entry.stock.ticker} · {entry.holding.shares} sh · avg{' '}
          {formatPrice(entry.holding.avgCostCentiCents)}
        </Text>
      </View>
      <View style={styles.holdingValueCol}>
        <Text style={styles.holdingValue}>{formatDollars(entry.marketValueCents)}</Text>
        <Text
          style={[styles.holdingPnl, positive ? styles.pnlUp : styles.pnlDown]}
          numberOfLines={1}
        >
          {positive ? '+' : ''}
          {formatDollars(entry.unrealizedCents)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing['2xl'],
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  errorText: { color: colors.textSecondary },
  retryBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  retryText: { color: colors.textPrimary, fontWeight: '600' },

  h1: {
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: spacing.lg,
  },

  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    gap: spacing.xs,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  heroValue: {
    fontFamily: 'Menlo',
    fontSize: 40,
    color: colors.primary,
    fontWeight: '800',
  },
  heroBreakdown: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2 },
  dailyWrap: { marginBottom: spacing.xl },
  breakdownText: {
    fontFamily: 'Menlo',
    fontSize: 12,
    color: colors.textSecondary,
  },

  holdingsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  holdingsTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  holdingsCount: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary },

  holdingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  holdingRowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  holdingNameCol: { flex: 1, minWidth: 0, gap: 2 },
  holdingName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  holdingSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
  holdingValueCol: { alignItems: 'flex-end' },
  holdingValue: { fontFamily: 'Menlo', fontSize: 14, color: colors.textPrimary },
  holdingPnl: { fontFamily: 'Menlo', fontSize: 12, marginTop: 2 },
  pnlUp: { color: colors.success },
  pnlDown: { color: colors.danger },

  divider: { height: spacing.sm },

  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing['2xl'],
    alignItems: 'center',
    gap: spacing.md,
  },
  emptyTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  emptyCopy: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },
  emptyBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.full,
  },
  emptyBtnText: { color: colors.background, fontWeight: '700' },
});
