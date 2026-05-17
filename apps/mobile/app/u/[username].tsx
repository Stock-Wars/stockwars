import {
  type PublicProfile,
  type PublicUserStocksResponse,
  type PublicUserTradesResponse,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDownRight, ArrowUpRight, ChevronLeft, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { MonthlyStocksBar } from '../../src/components/MonthlyStocksBar';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { ProfileStatsRow } from '../../src/components/ProfileStatsRow';
import { ShareButton } from '../../src/components/ShareButton';
import { withAlpha } from '../../src/lib/colors';
import { siteOrigin } from '../../src/lib/site-origin';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useDeferredLoading } from '../../src/lib/use-deferred-loading';
import { usePublicProfile } from '../../src/lib/use-public-profile';
import { useSafeBack } from '../../src/lib/use-safe-back';

/**
 * Public profile screen, /u/<username>. Port of apps/web's
 * (app)/u/[username]/page.tsx. Hero card with avatar + handle +
 * joined date, big lime net worth, three-stat divider row (P&L this
 * week / Stocks created / Trades made), monthly-stocks usage bar,
 * stocks-created grid, recent-activity feed.
 *
 * Suspense streaming on web → parallel Promise.all on mobile (the RN
 * runtime doesn't get the same SSR benefit). Stocks + trades fail
 * gracefully to empty arrays so a missing public route doesn't
 * 404 the entire screen.
 */
export default function PublicProfileScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const { state, refresh } = usePublicProfile(username ?? null);
  const [refreshing, setRefreshing] = useState(false);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }

  const showLoader = useDeferredLoading(state.kind === 'loading');
  if (state.kind === 'loading') {
    return showLoader ? <OrbitLoaderScreen /> : null;
  }

  if (state.kind === 'not_found' || state.kind === 'error') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={onBack} subtitle={username ? `@${username}` : null} />
        <View style={styles.errorBody}>
          <Text style={styles.errorTitle}>
            {state.kind === 'not_found' ? 'Trader not found.' : 'Could not load this profile.'}
          </Text>
          <Text style={styles.errorCopy}>
            {state.kind === 'not_found'
              ? `No one's trading as @${username} yet.`
              : 'Pull to retry.'}
          </Text>
        </View>
      </View>
    );
  }

  const { profile, stocks, trades } = state;
  const weeklyPnl = BigInt(profile.stats.weeklyRealizedPnlCents);
  const weeklyPositive = weeklyPnl >= 0n;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome
        onBack={onBack}
        subtitle={`@${profile.username}`}
        shareProfile={{
          username: profile.username,
          netWorthCents: profile.stats.netWorthCents,
        }}
      />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <HeroCard profile={profile} />
        <NetWorthBlock profile={profile} />
        <View style={styles.statsCard}>
          <ProfileStatsRow
            cells={[
              {
                label: 'P&L this week',
                value: `${weeklyPositive ? '+' : ''}${formatDollars(profile.stats.weeklyRealizedPnlCents, { compact: true })}`,
                accent: weeklyPositive ? 'up' : 'down',
              },
              {
                label: 'Stocks created',
                value: profile.stats.stocksCreated.toLocaleString('en-US'),
              },
              { label: 'Trades made', value: profile.stats.tradesMade.toLocaleString('en-US') },
            ]}
          />
        </View>
        <View style={styles.monthlyCard}>
          <MonthlyStocksBar usage={profile.monthlyStocks} />
        </View>
        {stocks.stocks.length > 0 ? (
          <StocksSection
            username={profile.username}
            stocks={stocks.stocks}
            total={profile.stats.stocksCreated}
          />
        ) : null}
        {trades.trades.length > 0 ? <TradesSection trades={trades.trades} /> : null}
      </ScrollView>
    </View>
  );
}

function HeroCard({ profile }: { profile: PublicProfile }) {
  const joined = new Date(profile.joinedAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return (
    <View style={styles.heroCard}>
      <Avatar username={profile.username} imageUrl={profile.profileImageUrl} size={64} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.heroHandle} numberOfLines={1}>
          @{profile.username}
        </Text>
        <Text style={styles.heroJoined}>Joined {joined}</Text>
      </View>
    </View>
  );
}

function NetWorthBlock({ profile }: { profile: PublicProfile }) {
  return (
    <View style={styles.netWorthCard}>
      <Text style={styles.dim}>Net worth</Text>
      <Text
        style={styles.netWorthValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityLabel={`Net worth ${formatDollars(profile.stats.netWorthCents)}`}
      >
        {formatDollars(profile.stats.netWorthCents)}
      </Text>
    </View>
  );
}

function StocksSection({
  username,
  stocks,
  total,
}: {
  username: string;
  stocks: PublicUserStocksResponse['stocks'];
  total: number;
}) {
  const router = useRouter();
  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Stocks by @{username}</Text>
        <Text style={styles.dim}>{total} total</Text>
      </View>
      <View style={styles.stocksGrid}>
        {stocks.map((s) => (
          <Pressable
            key={s.ticker}
            onPress={() => router.push(`/s/${encodeURIComponent(s.ticker)}`)}
            style={({ pressed }) => [styles.stockTile, pressed ? styles.stockTilePressed : null]}
            accessibilityRole="button"
          >
            <View style={styles.stockTileHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.stockTileName} numberOfLines={1}>
                  {s.displayName}
                </Text>
                <Text style={styles.stockTileSub} numberOfLines={1}>
                  ${s.ticker} · {s.holderCount} holder{s.holderCount === 1 ? '' : 's'}
                </Text>
              </View>
              {s.listed ? (
                <View style={styles.listedPill}>
                  <Sparkles size={9} color={colors.goldAccent} strokeWidth={2.25} />
                  <Text style={styles.listedPillText}>listed</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.stockTilePrice}>{formatPrice(s.priceCentiCents)}</Text>
            <Text style={styles.stockTileMcap}>
              market cap {formatDollars(s.marketCapCents, { compact: true })}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function TradesSection({ trades }: { trades: PublicUserTradesResponse['trades'] }) {
  const router = useRouter();
  return (
    <View style={{ gap: spacing.md }}>
      <Text style={styles.sectionTitle}>Recent activity</Text>
      <View style={{ gap: spacing.xs }}>
        {trades.map((t) => {
          const isBuy = t.type === 'BUY';
          return (
            <Pressable
              key={t.id}
              onPress={() => router.push(`/s/${encodeURIComponent(t.ticker)}`)}
              style={({ pressed }) => [styles.tradeRow, pressed ? styles.tradeRowPressed : null]}
            >
              <View style={[styles.tradeIcon, isBuy ? styles.tradeIconBuy : styles.tradeIconSell]}>
                {isBuy ? (
                  <ArrowUpRight size={16} color={colors.success} strokeWidth={2.25} />
                ) : (
                  <ArrowDownRight size={16} color={colors.danger} strokeWidth={2.25} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.tradeTitle} numberOfLines={1}>
                  {isBuy ? 'Bought' : 'Sold'} {t.stockDisplayName}
                </Text>
                <Text style={styles.tradeSub} numberOfLines={1}>
                  ${t.ticker} · {relativeTime(t.createdAt)}
                </Text>
              </View>
              <Text style={styles.tradeAmount}>
                {formatDollars(t.totalCents, { compact: true })}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function TopChrome({
  onBack,
  subtitle,
  shareProfile,
}: {
  onBack: () => void;
  subtitle: string | null;
  shareProfile?: { username: string; netWorthCents: string } | null;
}) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeHandle} numberOfLines={1}>
        {subtitle ?? 'Profile'}
      </Text>
      <View style={styles.chromeBtn}>
        {shareProfile ? (
          <ShareButton
            message={{
              context: 'profile',
              data: {
                username: shareProfile.username,
                netWorthCents: shareProfile.netWorthCents,
                url: `${siteOrigin()}/u/${encodeURIComponent(shareProfile.username)}`,
              },
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

function relativeTime(iso: string): string {
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 7 * 86_400) return `${Math.floor(diff / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },

  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeHandle: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontSize: 16,
    fontFamily: 'Menlo',
    flex: 1,
    textAlign: 'center',
  },

  errorBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.md,
  },
  errorTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  errorCopy: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },

  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  heroHandle: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' },
  heroJoined: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary, marginTop: 2 },

  netWorthCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.xs,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  netWorthValue: {
    fontFamily: 'Menlo',
    fontSize: 40,
    fontWeight: '800',
    color: colors.primary,
  },

  statsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  monthlyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },

  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },

  stocksGrid: { gap: spacing.sm },
  stockTile: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  stockTilePressed: { borderColor: withAlpha(colors.primary, 0.5) },
  stockTileHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  stockTileName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  stockTileSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  stockTilePrice: { fontFamily: 'Menlo', fontSize: 20, color: colors.primary, fontWeight: '700' },
  stockTileMcap: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },

  listedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: withAlpha(colors.goldAccent, 0.15),
  },
  listedPillText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.goldAccent,
    fontWeight: '700',
  },

  tradeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  tradeRowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  tradeIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tradeIconBuy: { backgroundColor: withAlpha(colors.success, 0.1) },
  tradeIconSell: { backgroundColor: withAlpha(colors.danger, 0.1) },
  tradeTitle: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  tradeSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  tradeAmount: { fontFamily: 'Menlo', fontSize: 14, color: colors.textPrimary, fontWeight: '600' },
});
