import {
  type CreatorRow,
  type LeaderboardPeriod,
  type StockLeaderboardRow,
  type TraderRow,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Avatar } from '../../src/components/Avatar';
import { ChangeBadge } from '../../src/components/ChangeBadge';
import { Header } from '../../src/components/Header';
import { Segmented } from '../../src/components/Segmented';
import { Skeleton } from '../../src/components/Skeleton';
import { withAlpha } from '../../src/lib/colors';
import { colors, radius, spacing } from '../../src/lib/theme';
import { type LeaderboardTab, useLeaderboard } from '../../src/lib/use-leaderboard';

/**
 * Boards tab. Two segmented controls:
 *   - Tab: Traders / Creators / Stocks (web's Clans tab is omitted —
 *     mobile doesn't expose Clans yet)
 *   - Period: All-time / This week
 *
 * Rendering is one FlatList per tab with rank pills on the left and
 * the metric on the right. Pull-to-refresh + offset-based infinite
 * scroll. Skipping the top-three-podium decoration the web uses — on
 * a narrow mobile column the podium ends up taller than the list it
 * announces, so the regular ranks read cleaner.
 */
export default function BoardsTab() {
  const [tab, setTab] = useState<LeaderboardTab>('traders');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all_time');

  return (
    <View style={styles.root}>
      <Header title="Boards" />
      <View style={styles.controls}>
        <Text style={styles.h1}>Leaderboards</Text>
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
  if (state.loading && state.rows.length === 0) {
    return (
      <View style={styles.skeletonBody}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} width="100%" height={56} radius="md" />
        ))}
      </View>
    );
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
            <ActivityIndicator color={colors.primary} />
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

  controls: { padding: spacing.lg, gap: spacing.md },
  h1: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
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

  skeletonBody: { padding: spacing.lg, gap: spacing.sm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary, fontSize: 14 },
  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
});
