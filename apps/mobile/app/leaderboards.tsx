import {
  type ClanLeaderboardRow,
  type CreatorRow,
  type LeaderboardPeriod,
  type StockLeaderboardRow,
  type TraderRow,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import {
  ChevronLeft,
  Crown,
  Hammer,
  type LucideIcon,
  Medal,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from 'lucide-react-native';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../src/components/Avatar';
import { ChangeBadge } from '../src/components/ChangeBadge';
import { ClanAvatar } from '../src/components/ClanAvatar';
import { OrbitLoaderScreen } from '../src/components/OrbitLoader';
import { ShareButton } from '../src/components/ShareButton';
import { StockImage } from '../src/components/StockImage';
import { StockWarsDots } from '../src/components/StockWarsDots';
import { StyledUsername } from '../src/components/StyledUsername';
import { withAlpha } from '../src/lib/colors';
import { siteOrigin } from '../src/lib/site-origin';
import { colors, radius, spacing } from '../src/lib/theme';
import { type ClanSort, type LeaderboardTab, useLeaderboard } from '../src/lib/use-leaderboard';
import { useSafeBack } from '../src/lib/use-safe-back';

const TAB_OPTIONS: ReadonlyArray<{ key: LeaderboardTab; label: string; icon: LucideIcon }> = [
  { key: 'traders', label: 'Traders', icon: Trophy },
  { key: 'creators', label: 'Creators', icon: Hammer },
  { key: 'stocks', label: 'Stocks', icon: Zap },
  { key: 'clans', label: 'Clans', icon: Users },
];

const PERIOD_OPTIONS: ReadonlyArray<{ key: LeaderboardPeriod; label: string }> = [
  { key: 'all_time', label: 'All time' },
  { key: 'weekly', label: 'This week' },
];

const CLAN_SORT_OPTIONS: ReadonlyArray<{ key: ClanSort; label: string }> = [
  { key: 'networth', label: 'Highest net worth' },
  { key: 'members', label: 'Most members' },
];

/**
 * Leaderboards screen. Reached from the More tab → Leaderboards row.
 * Two segmented controls:
 *   - Tab: Traders / Creators / Stocks (Clans omitted on mobile)
 *   - Period: All-time / This week
 *
 * Visual hierarchy:
 *   - Top 3 render as a podium (gold / silver / bronze) with #1
 *     centered and elevated.
 *   - Ranks 4+ stream below in a denser list with per-rank accents.
 */
export default function LeaderboardsScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const [tab, setTab] = useState<LeaderboardTab>('traders');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all_time');
  const [clanSort, setClanSort] = useState<ClanSort>('networth');

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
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
      <View style={styles.tabRow}>
        {TAB_OPTIONS.map((t) => {
          const Icon = t.icon;
          const active = t.key === tab;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={({ pressed }) => [
                styles.tabPill,
                active ? styles.tabPillActive : null,
                pressed ? styles.tabPillPressed : null,
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Icon
                color={active ? colors.background : colors.textSecondary}
                size={13}
                strokeWidth={2.25}
              />
              <Text style={[styles.tabPillText, active ? styles.tabPillTextActive : null]}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'clans' ? (
        <View style={styles.periodRow}>
          {CLAN_SORT_OPTIONS.map((s) => {
            const active = s.key === clanSort;
            return (
              <Pressable
                key={s.key}
                onPress={() => setClanSort(s.key)}
                style={({ pressed }) => [
                  styles.periodPill,
                  active ? styles.periodPillActive : null,
                  pressed ? styles.periodPillPressed : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.periodPillText, active ? styles.periodPillTextActive : null]}>
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.periodRow}>
          {PERIOD_OPTIONS.map((p) => {
            const active = p.key === period;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPeriod(p.key)}
                style={({ pressed }) => [
                  styles.periodPill,
                  active ? styles.periodPillActive : null,
                  pressed ? styles.periodPillPressed : null,
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.periodPillText, active ? styles.periodPillTextActive : null]}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {tab === 'traders' ? (
        <TradersBoard period={period} />
      ) : tab === 'creators' ? (
        <CreatorsBoard period={period} />
      ) : tab === 'stocks' ? (
        <StocksBoard period={period} />
      ) : (
        <ClansBoard sort={clanSort} />
      )}
    </View>
  );
}

// ---------- Boards ----------

function TradersBoard({ period }: { period: LeaderboardPeriod }) {
  const router = useRouter();
  const { state, refresh, loadMore } = useLeaderboard('traders', period);
  return (
    <BoardList
      state={state}
      refresh={refresh}
      loadMore={loadMore}
      keyExtractor={(r) => r.userId}
      renderPodium={(rows: TraderRow[]) => (
        <Podium
          rows={rows.slice(0, 3)}
          onPress={(r) => router.push(`/u/${encodeURIComponent(r.username)}`)}
          getName={(r) => (
            <StyledUsername
              username={r.username}
              cosmetics={r}
              style={styles.podiumName}
              numberOfLines={1}
            />
          )}
          getNameLabel={(r) => `@${r.username}`}
          getValue={(r) =>
            formatDollars(r.netWorthCents, { compact: true, compactThreshold: 1_000 })
          }
          getAvatar={(r) => (
            <Avatar username={r.username} imageUrl={r.profileImageUrl} size={48} bare />
          )}
        />
      )}
      renderRow={(row: TraderRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/u/${encodeURIComponent(row.username)}`)}
        >
          <RankBadge rank={row.rank} />
          <Avatar username={row.username} imageUrl={row.profileImageUrl} size={40} bare />
          <View style={styles.rowMain}>
            <StyledUsername
              username={row.username}
              cosmetics={row}
              style={styles.rowName}
              numberOfLines={1}
            />
            {row.weekGainCents !== null ? (
              <View style={styles.rowSubRow}>
                <TrendingUp size={10} color={colors.success} strokeWidth={2.5} />
                <Text style={styles.rowSub}>
                  +{formatDollars(row.weekGainCents, { compact: true })} this week
                </Text>
              </View>
            ) : (
              <Text style={styles.rowSub}>Trader</Text>
            )}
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
      renderPodium={(rows: CreatorRow[]) => (
        <Podium
          rows={rows.slice(0, 3)}
          onPress={(r) => router.push(`/u/${encodeURIComponent(r.username)}`)}
          getName={(r) => (
            <StyledUsername
              username={r.username}
              cosmetics={r}
              style={styles.podiumName}
              numberOfLines={1}
            />
          )}
          getNameLabel={(r) => `@${r.username}`}
          getValue={(r) => formatDollars(r.cashInCents, { compact: true })}
          getAvatar={(r) => (
            <Avatar username={r.username} imageUrl={r.profileImageUrl} size={48} bare />
          )}
        />
      )}
      renderRow={(row: CreatorRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/u/${encodeURIComponent(row.username)}`)}
        >
          <RankBadge rank={row.rank} />
          <Avatar username={row.username} imageUrl={row.profileImageUrl} size={40} bare />
          <View style={styles.rowMain}>
            <StyledUsername
              username={row.username}
              cosmetics={row}
              style={styles.rowName}
              numberOfLines={1}
            />
            <Text style={styles.rowSub} numberOfLines={1}>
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
      renderPodium={(rows: StockLeaderboardRow[]) => (
        <Podium
          rows={rows.slice(0, 3)}
          onPress={(r) => router.push(`/s/${encodeURIComponent(r.ticker)}`)}
          getName={(r) => r.displayName}
          getNameLabel={(r) => r.displayName}
          getValue={(r) => formatPrice(r.currentPriceCentiCents)}
          getAvatar={(r) => (
            <StockImage
              ticker={r.ticker}
              customImageUrl={r.customImageUrl}
              customColorPrimary={r.customColorPrimary}
              customColorAccent={r.customColorAccent}
              size={48}
            />
          )}
        />
      )}
      renderRow={(row: StockLeaderboardRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/s/${encodeURIComponent(row.ticker)}`)}
        >
          <RankBadge rank={row.rank} />
          <StockImage
            ticker={row.ticker}
            customImageUrl={row.customImageUrl}
            customColorPrimary={row.customColorPrimary}
            customColorAccent={row.customColorAccent}
            size={40}
          />
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={1}>
              {row.displayName}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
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

function ClansBoard({ sort }: { sort: ClanSort }) {
  const router = useRouter();
  // Period is ignored by the API for clans — we just satisfy the
  // hook signature. `sort` toggles between net-worth ranking and
  // member-count ranking on the server.
  const { state, refresh, loadMore } = useLeaderboard('clans', 'all_time', sort);
  const formatPrimary = (r: ClanLeaderboardRow) =>
    sort === 'members'
      ? `${r.memberCount.toLocaleString('en-US')} member${r.memberCount === 1 ? '' : 's'}`
      : formatDollars(r.totalNetWorthCents, { compact: true, compactThreshold: 1_000 });
  const formatSecondary = (r: ClanLeaderboardRow) =>
    sort === 'members'
      ? formatDollars(r.totalNetWorthCents, { compact: true, compactThreshold: 1_000 })
      : `${r.memberCount} member${r.memberCount === 1 ? '' : 's'}`;
  return (
    <BoardList
      state={state}
      refresh={refresh}
      loadMore={loadMore}
      keyExtractor={(r) => r.clanId}
      renderPodium={(rows: ClanLeaderboardRow[]) => (
        <Podium
          rows={rows.slice(0, 3)}
          onPress={(r) => router.push(`/clans/${encodeURIComponent(r.slug)}`)}
          getName={(r) => r.name}
          getNameLabel={(r) => r.name}
          getValue={formatPrimary}
          getAvatar={(r) => <ClanAvatar imageUrl={r.imageUrl} name={r.name} size={48} />}
        />
      )}
      renderRow={(row: ClanLeaderboardRow) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          onPress={() => router.push(`/clans/${encodeURIComponent(row.slug)}`)}
        >
          <RankBadge rank={row.rank} />
          <ClanAvatar imageUrl={row.imageUrl} name={row.name} size={40} />
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={1}>
              {row.name}
            </Text>
            <Text style={styles.rowSub} numberOfLines={1}>
              {formatSecondary(row)}
            </Text>
          </View>
          <Text style={styles.metric}>{formatPrimary(row)}</Text>
        </Pressable>
      )}
    />
  );
}

// ---------- Shared ----------

function BoardList<R extends { rank: number }>({
  state,
  refresh,
  loadMore,
  keyExtractor,
  renderRow,
  renderPodium,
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
  renderPodium: (rows: R[]) => React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const initialLoading = state.loading && state.rows.length === 0;
  if (initialLoading) {
    return <OrbitLoaderScreen />;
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
  const rest = state.rows.slice(3);
  return (
    <FlatList
      data={rest}
      keyExtractor={keyExtractor}
      renderItem={({ item }) => <View>{renderRow(item)}</View>}
      ItemSeparatorComponent={() => <View style={styles.divider} />}
      ListHeaderComponent={
        <View style={styles.listHeader}>
          {renderPodium(state.rows)}
          {rest.length > 0 ? <Text style={styles.subHeader}>The rest</Text> : null}
        </View>
      }
      contentContainerStyle={[
        styles.listContent,
        { paddingBottom: insets.bottom + spacing['2xl'] },
      ]}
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
            <StockWarsDots size="md" />
          </View>
        ) : null
      }
    />
  );
}

/**
 * Three-up podium for the leaderboard's top 3. #1 sits centered and
 * a hair taller, flanked by #2 (left) and #3 (right). Each tile is
 * tappable and routes to the corresponding detail page via the
 * caller-supplied `onPress`. Falls back to fewer cells when the
 * board doesn't yet have 3 ranked entries.
 */
function Podium<R>({
  rows,
  onPress,
  getName,
  getNameLabel,
  getValue,
  getAvatar,
}: {
  rows: R[];
  onPress: (row: R) => void;
  /** Returns the display label as a renderable node — lets traders /
   *  creators pass a `<StyledUsername>` so the podium picks up VIP
   *  color + glow without losing the styled text contract. */
  getName: (row: R) => React.ReactNode;
  /** Plain-string version of the same label, for the accessibility
   *  label on the tile Pressable. Always a string for VoiceOver. */
  getNameLabel: (row: R) => string;
  getValue: (row: R) => string;
  getAvatar: (row: R) => React.ReactNode;
}) {
  const first = rows[0];
  const second = rows[1];
  const third = rows[2];

  return (
    <View style={podium.wrap}>
      <View style={podium.row}>
        {/* Second */}
        <View style={[podium.cell, podium.cellSecond]}>
          {second ? (
            <PodiumTile
              row={second}
              place={2}
              {...{ onPress, getName, getNameLabel, getValue, getAvatar }}
            />
          ) : null}
        </View>
        {/* First — centered, elevated */}
        <View style={[podium.cell, podium.cellFirst]}>
          {first ? (
            <PodiumTile
              row={first}
              place={1}
              {...{ onPress, getName, getNameLabel, getValue, getAvatar }}
            />
          ) : null}
        </View>
        {/* Third */}
        <View style={[podium.cell, podium.cellThird]}>
          {third ? (
            <PodiumTile
              row={third}
              place={3}
              {...{ onPress, getName, getNameLabel, getValue, getAvatar }}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const PODIUM_ACCENT: Record<1 | 2 | 3, string> = {
  1: colors.goldAccent,
  2: '#C0C8DA',
  3: '#CD7F32',
};

function PodiumTile<R>({
  row,
  place,
  onPress,
  getName,
  getNameLabel,
  getValue,
  getAvatar,
}: {
  row: R;
  place: 1 | 2 | 3;
  onPress: (row: R) => void;
  getName: (row: R) => React.ReactNode;
  getNameLabel: (row: R) => string;
  getValue: (row: R) => string;
  getAvatar: (row: R) => React.ReactNode;
}) {
  const accent = PODIUM_ACCENT[place];
  const nameNode = getName(row);
  // All three podium tiles share the same dark surface; only the
  // border, medal, and value text carry the metallic accent. The
  // previous per-tile tinted background made #2 and #3 read as
  // washed-out gray/orange blocks instead of a single coherent
  // podium row.
  return (
    <Pressable
      onPress={() => onPress(row)}
      style={({ pressed }) => [
        // Single shared tile style — every place uses the same min
        // height, padding, border weight, and bg alpha. The only
        // difference between #1 / #2 / #3 is the accent color
        // (border + medal + value text) and the 10px elevation on
        // #1 that lives on the wrapping `cellFirst` cell.
        podium.tile,
        { backgroundColor: withAlpha(accent, 0.15), borderColor: accent },
        pressed ? { backgroundColor: withAlpha(accent, 0.22) } : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${getNameLabel(row)}, rank ${place}`}
    >
      <View style={[podium.medal, { backgroundColor: accent }]}>
        {place === 1 ? (
          <Crown color={colors.background} size={12} strokeWidth={2.5} />
        ) : (
          <Medal color={colors.background} size={12} strokeWidth={2.5} />
        )}
      </View>
      <View style={place === 1 ? podium.avatarWrapFirst : podium.avatarWrap}>{getAvatar(row)}</View>
      {typeof nameNode === 'string' ? (
        <Text style={podium.name} numberOfLines={1}>
          {nameNode}
        </Text>
      ) : (
        <View style={podium.nameWrap}>{nameNode}</View>
      )}
      <Text style={[podium.value, { color: accent }]} numberOfLines={1}>
        {getValue(row)}
      </Text>
    </Pressable>
  );
}

/**
 * Rank pill for ranks 4+. The first three live on the podium; this
 * is the compact list affordance. Color shifts subtly based on
 * decile to add scannable structure without screaming.
 */
function RankBadge({ rank }: { rank: number }) {
  const top10 = rank <= 10;
  return (
    <View style={[styles.rankBadge, top10 ? styles.rankBadgeHot : null]}>
      <Text style={[styles.rankBadgeText, top10 ? styles.rankBadgeTextHot : null]}>{rank}</Text>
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
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: 6,
  },
  tabPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabPillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tabPillPressed: { opacity: 0.85 },
  tabPillText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  tabPillTextActive: { color: colors.background },

  periodRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  periodPill: {
    flex: 1,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  periodPillActive: {
    backgroundColor: withAlpha(colors.primary, 0.14),
    borderColor: withAlpha(colors.primary, 0.6),
  },
  periodPillPressed: { opacity: 0.85 },
  periodPillText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  periodPillTextActive: { color: colors.primary },

  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing['2xl'] },
  listHeader: { gap: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl },
  subHeader: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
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
    minHeight: 60,
  },
  rowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  rowMain: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  podiumName: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 2,
    maxWidth: '100%',
  },
  rowSub: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11 },
  rowSubRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },

  metric: { fontFamily: 'Menlo', color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  metricCol: { alignItems: 'flex-end', gap: 2 },

  rankBadge: {
    width: 30,
    height: 30,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankBadgeHot: { backgroundColor: withAlpha(colors.primary, 0.12) },
  rankBadgeText: {
    fontFamily: 'Menlo',
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  rankBadgeTextHot: { color: colors.primary },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary, fontSize: 14 },
  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
});

const podium = StyleSheet.create({
  wrap: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
  },
  cell: { flex: 1, minWidth: 0 },
  cellFirst: { transform: [{ translateY: -10 }] },
  cellSecond: {},
  cellThird: {},

  tile: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    // Thick metallic edge — 2.5 px reads cleanly on every device
    // and the inline `borderColor: accent` override (per-place
    // gold/silver/bronze) always wins because we declare a default
    // here so RN can't fall back to transparent.
    borderWidth: 2.5,
    borderColor: colors.border,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
    minHeight: 160,
    flex: 1,
  },
  medal: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrap: { marginTop: 2 },
  avatarWrapFirst: { marginTop: 2 },
  name: {
    color: colors.textPrimary,
    fontWeight: '700',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  nameWrap: { alignItems: 'center', paddingHorizontal: 2, alignSelf: 'stretch' },
  value: {
    fontFamily: 'Menlo',
    fontWeight: '800',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 2,
  },
});
