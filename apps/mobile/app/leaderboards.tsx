import {
  type CreatorRow,
  type LeaderboardPeriod,
  type StockLeaderboardRow,
  type TraderRow,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../src/components/Avatar';
import { ChangeBadge } from '../src/components/ChangeBadge';
import { OrbitLoaderMini, OrbitLoaderScreen } from '../src/components/OrbitLoader';
import { Segmented } from '../src/components/Segmented';
import { ShareButton } from '../src/components/ShareButton';
import { withAlpha } from '../src/lib/colors';
import { siteOrigin } from '../src/lib/site-origin';
import { colors, radius, spacing } from '../src/lib/theme';
import { useDeferredLoading } from '../src/lib/use-deferred-loading';
import { type LeaderboardTab, useLeaderboard } from '../src/lib/use-leaderboard';

/**
 * Leaderboards screen. Reached from the More tab → Leaderboards row.
 * Two segmented controls:
 *   - Tab: Traders / Creators / Stocks (Clans omitted on mobile)
 *   - Period: All-time / This week
 *
 * Pushed onto the stack with a back chevron rather than the shared
 * Header — it's a destination, not a tab home.
 */
export default function LeaderboardsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<LeaderboardTab>('traders');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all_time');

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          style={styles.chromeBtn}
          accessibilityLabel="Back"
        >
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Leaderboards</Text>
        <View style={styles.chromeBtn}>
          <ShareButton
            message={{
              context: 'leaderboard',
              data: {
                rank: 0,
                category: 'all',
                url: `${siteOrigin()}/leaderboards`,
              },
            }}
          />
        </View>
      </View>
      <View style={styles.controls}>
        <View style={styles.segments}>
          <Segmented
            options={[
              { key: 'traders', label: 'Traders' },
              { key: 'creators', label: 'Creators' },
              { key: 'stocks', label: 'Stocks' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <Segmented
            options={[
              { key: 'all_time', label: 'All time' },
              { key: 'weekly', label: 'This week' },
            ]}
            value={period}
            onChange={setPeriod}
          />
        </View>
      </View>
      {tab === 'traders' ? (
        <TradersBoard period={period} />
      ) : tab === 'creators' ? (
        <CreatorsBoard period={period} />
      ) : (
        <StocksBoard period={period} />
      )}
    </View>
  );
}

function TradersBoard({ period }: { period: LeaderboardPeriod }) {
  const router = useRouter();
  const { state, refresh, loadMore } = useLeaderboard('traders', period);
  return (
    <BoardList
      state={state}
      refresh={refresh}
      loadMore={loadMore}
      keyExtractor={(r) => r.userId}
      renderRow={(row: TraderRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/u/${encodeURIComponent(row.username)}`)}
        >
          <RankPill rank={row.rank} />
          <Avatar username={row.username} imageUrl={row.profileImageUrl} size={36} bare />
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={1}>
              @{row.username}
            </Text>
            {row.weekGainCents !== null ? (
              <Text style={styles.rowSub}>
                Week ±{formatDollars(row.weekGainCents, { compact: true })}
              </Text>
            ) : null}
          </View>
          <Text style={styles.metric}>
            {formatDollars(row.netWorthCents, { compact: true, compactThreshold: 1_000 })}
          </Text>
        </Pressable>
      )}
    />
  );
}

function CreatorsBoard({ period }: { period: LeaderboardPeriod }) {
  const router = useRouter();
  const { state, refresh, loadMore } = useLeaderboard('creators', period);
  return (
    <BoardList
      state={state}
      refresh={refresh}
      loadMore={loadMore}
      keyExtractor={(r) => r.userId}
      renderRow={(row: CreatorRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/u/${encodeURIComponent(row.username)}`)}
        >
          <RankPill rank={row.rank} />
          <Avatar username={row.username} imageUrl={row.profileImageUrl} size={36} bare />
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={1}>
              @{row.username}
            </Text>
            <Text style={styles.rowSub}>
              {row.stocksCount} stock{row.stocksCount === 1 ? '' : 's'}
              {row.topStock ? ` · top $${row.topStock.ticker}` : ''}
            </Text>
          </View>
          <Text style={styles.metric}>{formatDollars(row.cashInCents, { compact: true })}</Text>
        </Pressable>
      )}
    />
  );
}

function StocksBoard({ period }: { period: LeaderboardPeriod }) {
  const router = useRouter();
  const { state, refresh, loadMore } = useLeaderboard('stocks', period);
  return (
    <BoardList
      state={state}
      refresh={refresh}
      loadMore={loadMore}
      keyExtractor={(r) => r.stockId}
      renderRow={(row: StockLeaderboardRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/s/${encodeURIComponent(row.ticker)}`)}
        >
          <RankPill rank={row.rank} />
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={1}>
              {row.displayName}
            </Text>
            <Text style={styles.rowSub}>
              ${row.ticker} · vol {formatDollars(row.volumeCents, { compact: true })}
            </Text>
          </View>
          <View style={styles.metricCol}>
            <Text style={styles.metric}>{formatPrice(row.currentPriceCentiCents)}</Text>
            {row.gainBps !== null ? <ChangeBadge bps={row.gainBps} /> : null}
          </View>
        </Pressable>
      )}
    />
  );
}

function BoardList<R>({
  state,
  refresh,
  loadMore,
  keyExtractor,
  renderRow,
}: {
  state: {
    rows: R[];
    loading: boolean;
    refreshing: boolean;
    error: string | null;
    hasMore: boolean;
  };
  refresh: () => void;
  loadMore: () => void;
  keyExtractor: (row: R) => string;
  renderRow: (row: R) => React.ReactNode;
}) {
  const initialLoading = state.loading && state.rows.length === 0;
  const showLoader = useDeferredLoading(initialLoading);
  if (initialLoading) {
    return showLoader ? <OrbitLoaderScreen /> : null;
  }
  if (state.error && state.rows.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{state.error}</Text>
      </View>
    );
  }
  if (state.rows.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>No rankings yet.</Text>
      </View>
    );
  }
  return (
    <FlatList
      data={state.rows}
      keyExtractor={keyExtractor}
      renderItem={({ item }) => <View>{renderRow(item)}</View>}
      ItemSeparatorComponent={() => <View style={styles.divider} />}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={state.refreshing}
          onRefresh={refresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (state.hasMore && !state.loading) loadMore();
      }}
      ListFooterComponent={
        state.loading && state.rows.length > 0 ? (
          <View style={styles.footerLoader}>
            <OrbitLoaderMini />
          </View>
        ) : null
      }
    />
  );
}

function RankPill({ rank }: { rank: number }) {
  // First three ranks get the gold accent — same affordance the web's
  // TopThreePodium uses, scaled down to a compact inline pill.
  const isTop = rank <= 3;
  return (
    <View style={[styles.rankPill, isTop ? styles.rankPillTop : null]}>
      <Text style={[styles.rankText, isTop ? styles.rankTextTop : null]}>{rank}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },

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
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  controls: { padding: spacing.lg, gap: spacing.md },
  segments: { gap: spacing.sm, flexDirection: 'row', flexWrap: 'wrap' },

  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing['2xl'] },
  divider: { height: spacing.xs },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
  },
  rowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  rowSub: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11 },

  metric: { fontFamily: 'Menlo', color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  metricCol: { alignItems: 'flex-end' },

  rankPill: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankPillTop: { backgroundColor: withAlpha(colors.goldAccent, 0.2) },
  rankText: {
    fontFamily: 'Menlo',
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  rankTextTop: { color: colors.goldAccent },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary, fontSize: 14 },
  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
});
