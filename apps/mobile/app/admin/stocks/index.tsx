import { type AdminStockListRow, ApiError, formatDollars } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, Search, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../../src/components/OrbitLoader';
import { StockWarsDots } from '../../../src/components/StockWarsDots';
import { useApi } from '../../../src/lib/api';
import { withAlpha } from '../../../src/lib/colors';
import { colors, radius, spacing } from '../../../src/lib/theme';
import { useSafeBack } from '../../../src/lib/use-safe-back';

/**
 * Admin → Stocks. Paginated stock list with a debounced search and
 * force-delete via a 2-step confirm. Read access for watchers; the
 * server returns 403 on the destructive endpoint for them and we
 * surface that as an alert.
 */
export default function AdminStocksScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();
  const [stocks, setStocks] = useState<AdminStockListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceHandle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  useEffect(() => {
    if (debounceHandle.current) clearTimeout(debounceHandle.current);
    debounceHandle.current = setTimeout(() => setDebouncedQ(search), 250);
    return () => {
      if (debounceHandle.current) clearTimeout(debounceHandle.current);
    };
  }, [search]);

  const load = useCallback(async () => {
    try {
      const res = await api.adminListStocks({ limit: 50, q: debouncedQ || undefined });
      setStocks(res.stocks);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListStocks failed', err);
    } finally {
      setLoading(false);
    }
  }, [api, debouncedQ]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await api.adminListStocks({ limit: 50, q: debouncedQ || undefined, cursor });
      setStocks((prev) => [...prev, ...res.stocks]);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListStocks more failed', err);
    } finally {
      setLoadingMore(false);
    }
  }

  function confirmForceDelete(row: AdminStockListRow) {
    Alert.alert(
      `Force-delete $${row.ticker}?`,
      'Permanent. Settles all holders at the current price and refunds the creator.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Force delete',
          style: 'destructive',
          onPress: () => void forceDelete(row),
        },
      ],
    );
  }

  async function forceDelete(row: AdminStockListRow) {
    if (actingId) return;
    setActingId(row.id);
    try {
      await api.adminForceDeleteStock(row.id, {
        reason: 'mobile admin force-delete',
        settleHolders: true,
        refundCreator: true,
      });
      setStocks((prev) => prev.filter((s) => s.id !== row.id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        Alert.alert('Read-only', "Watchers can't force-delete. Hand off to an admin.");
      } else {
        Alert.alert('Could not delete', 'Try again, or use the web admin.');
      }
    } finally {
      setActingId(null);
    }
  }

  if (loading) return <OrbitLoaderScreen />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Stocks</Text>
        <View style={styles.chromeBtn} />
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by ticker or name…"
            placeholderTextColor={colors.textSecondary}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>

      <FlatList
        data={stocks}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              style={{ flex: 1, minWidth: 0 }}
              onPress={() => router.push(`/admin/stocks/${encodeURIComponent(item.id)}`)}
            >
              <Text style={styles.rowName} numberOfLines={1}>
                ${item.ticker} · {item.displayName}
              </Text>
              <Text style={styles.rowSub} numberOfLines={1}>
                by @{item.creator.username} ·{' '}
                {formatDollars(item.marketCapCents, { compact: true })} mcap · {item.holderCount}{' '}
                holders
              </Text>
              {item.forceDeletedAt ? (
                <Text style={styles.removed}>
                  force-deleted {relativeTime(item.forceDeletedAt)}
                </Text>
              ) : null}
            </Pressable>
            {item.forceDeletedAt ? null : (
              <Pressable
                onPress={() => confirmForceDelete(item)}
                disabled={actingId === item.id}
                style={({ pressed }) => [
                  styles.deleteBtn,
                  pressed && actingId !== item.id ? styles.deleteBtnPressed : null,
                  actingId === item.id ? styles.deleteBtnBusy : null,
                ]}
              >
                {actingId === item.id ? (
                  <StockWarsDots size="sm" />
                ) : (
                  <Trash2 color={colors.danger} size={16} strokeWidth={2.25} />
                )}
              </Pressable>
            )}
          </View>
        )}
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: insets.bottom + spacing['2xl'] },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => void loadMore()}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.footerLoader}>
              <StockWarsDots size="md" />
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              {debouncedQ ? `No stocks match "${debouncedQ}".` : 'No stocks yet.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86_400)}d ago`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },

  searchRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  searchBox: {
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

  listContent: { paddingHorizontal: spacing.lg },
  divider: { height: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  removed: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.danger,
    fontWeight: '700',
    marginTop: 2,
  },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.danger, 0.1),
    borderWidth: 1,
    borderColor: withAlpha(colors.danger, 0.4),
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtnPressed: { backgroundColor: withAlpha(colors.danger, 0.2) },
  deleteBtnBusy: { opacity: 0.6 },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
