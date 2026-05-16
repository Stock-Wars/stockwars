import type { DiscoveryFilter } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import {
  Award,
  Crown,
  Flame,
  type LucideIcon,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FilterChip } from '../../src/components/FilterChip';
import { Header } from '../../src/components/Header';
import { Skeleton } from '../../src/components/Skeleton';
import { StockCard } from '../../src/components/StockCard';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useDiscoveryFeed } from '../../src/lib/use-discovery-feed';

const CHIPS: Array<{ key: DiscoveryFilter; label: string; icon: LucideIcon }> = [
  { key: 'trending', label: 'Trending', icon: Flame },
  { key: 'top_gainers_24h', label: 'Top gainers', icon: TrendingUp },
  { key: 'top_losers_24h', label: 'Top losers', icon: TrendingDown },
  { key: 'most_expensive', label: 'Priciest', icon: Crown },
  { key: 'newly_listed', label: 'New', icon: Sparkles },
  { key: 'listed', label: 'Listed', icon: Award },
];

/**
 * Markets tab (formerly the bare Home placeholder). Mirrors the web's
 * StockListShell:
 *   - Search bar (debounced 250ms) overrides chips while typing.
 *   - Six filter chips rank by trending / gainers / losers / priciest
 *     / new / listed.
 *   - FlatList of StockCards with pull-to-refresh + infinite scroll.
 *   - Skeleton placeholders during first load; an inline pill at the
 *     tail when loading more.
 *
 * Filter selection is per-session only on mobile (no localStorage
 * persistence). The Markets tab is a destination users return to
 * frequently — resetting to Trending on cold launch is the right
 * default for the first surface after sign-in.
 */
export default function MarketsTab() {
  const router = useRouter();
  const [filter, setFilter] = useState<DiscoveryFilter>('trending');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceHandle = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (debounceHandle.current) clearTimeout(debounceHandle.current);
    debounceHandle.current = setTimeout(() => setDebouncedQ(searchInput), 250);
    return () => {
      if (debounceHandle.current) clearTimeout(debounceHandle.current);
    };
  }, [searchInput]);

  const { state, refresh, loadMore } = useDiscoveryFeed(filter, debouncedQ);
  const isSearching = debouncedQ.trim().length > 0;

  const listHeader = useMemo(
    () => (
      <View>
        <Text style={styles.h1}>All stocks</Text>
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
            <TextInput
              value={searchInput}
              onChangeText={setSearchInput}
              placeholder="Search stocks by ticker or name…"
              placeholderTextColor={colors.textSecondary}
              style={styles.searchInput}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
          <Pressable
            onPress={() => router.push('/(tabs)/create')}
            style={({ pressed }) => [styles.createBtn, pressed ? styles.createBtnPressed : null]}
            accessibilityRole="button"
          >
            <Text style={styles.createBtnText}>Create stock</Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
          // While searching, chips read disabled — search overrides
          // them on the server side anyway. Lower the opacity to make
          // that explicit and skip taps.
          style={isSearching ? { opacity: 0.4 } : null}
          scrollEnabled={!isSearching}
        >
          {CHIPS.map((c) => (
            <FilterChip
              key={c.key}
              label={c.label}
              icon={c.icon}
              active={filter === c.key}
              onPress={() => {
                if (isSearching) return;
                setFilter(c.key);
                setSearchInput('');
              }}
            />
          ))}
        </ScrollView>
      </View>
    ),
    [searchInput, isSearching, filter, router],
  );

  return (
    <View style={styles.root}>
      <Header title="Markets" />
      <FlatList
        data={state.items}
        keyExtractor={(item) => item.stockId}
        renderItem={({ item }) => <StockCard item={item} />}
        ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
        ListHeaderComponent={listHeader}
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
          if (state.cursor && !state.loadingMore && !state.loading) void loadMore();
        }}
        ListEmptyComponent={
          state.loading ? (
            <SkeletonList />
          ) : state.error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{state.error}</Text>
            </View>
          ) : isSearching ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                No stocks match <Text style={styles.emptyMono}>"{debouncedQ}"</Text>.
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>No stocks yet — be the first.</Text>
              <Pressable onPress={() => router.push('/(tabs)/create')} style={styles.emptyBtn}>
                <Text style={styles.emptyBtnText}>Create the first stock</Text>
              </Pressable>
            </View>
          )
        }
        ListFooterComponent={
          state.loadingMore ? (
            <View style={styles.footerLoader}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : null
        }
      />
    </View>
  );
}

function SkeletonList() {
  return (
    <View style={{ gap: spacing.md }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonCard}>
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Skeleton width={56} height={56} radius="md" />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="70%" height={20} />
              <Skeleton width="40%" height={12} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Skeleton width={90} height={22} />
            <Skeleton width={60} height={16} />
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.lg }}>
            <Skeleton width={80} height={16} />
            <Skeleton width={80} height={16} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing['2xl'],
    gap: spacing.md,
  },
  h1: {
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: spacing.lg,
  },
  searchRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    height: 40,
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontFamily: 'Menlo',
    fontSize: 13,
    paddingVertical: 0,
  },
  createBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    height: 40,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createBtnPressed: { opacity: 0.85 },
  createBtnText: { color: colors.background, fontSize: 13, fontWeight: '700' },
  chipsRow: { gap: spacing.xs, paddingRight: spacing.lg, marginBottom: spacing.lg },

  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing['2xl'],
    alignItems: 'center',
    gap: spacing.lg,
  },
  emptyText: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },
  emptyMono: { fontFamily: 'Menlo', color: colors.textPrimary },
  emptyBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.full,
  },
  emptyBtnText: { color: colors.background, fontWeight: '700' },

  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
});
