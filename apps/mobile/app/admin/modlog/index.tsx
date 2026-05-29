import type { ModLogRow } from '@stockwars/api-client';
import { Stack } from 'expo-router';
import { ChevronLeft, ScrollText } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../../src/components/OrbitLoader';
import { StockWarsDots } from '../../../src/components/StockWarsDots';
import { useApi } from '../../../src/lib/api';
import { withAlpha } from '../../../src/lib/colors';
import { colors, radius, spacing } from '../../../src/lib/theme';
import { useSafeBack } from '../../../src/lib/use-safe-back';

/**
 * Admin → Mod log. Append-only audit trail: every admin mutation
 * (approve / reject / strike / force-delete / role change) writes a
 * row with the admin's id, the action verb, the target id, and an
 * optional reason. This is the receipts view — read-only, paginated
 * via cursor.
 */
export default function AdminModlogScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const [rows, setRows] = useState<ModLogRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.adminListModLogV2({ limit: 50 });
      setRows(res.rows);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListModLog failed', err);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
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
      const res = await api.adminListModLogV2({ cursor, limit: 50 });
      setRows((prev) => [...prev, ...res.rows]);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] modlog more failed', err);
    } finally {
      setLoadingMore(false);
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
        <Text style={styles.chromeTitle}>Mod log</Text>
        <View style={styles.chromeBtn} />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.iconWrap}>
              <ScrollText color={colors.primary} size={14} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.action}>{formatAction(item.action)}</Text>
              <Text style={styles.detail} numberOfLines={1}>
                target {item.targetId}
              </Text>
              {item.reason ? (
                <Text style={styles.reason} numberOfLines={2}>
                  {item.reason}
                </Text>
              ) : null}
            </View>
            <Text style={styles.time}>{relativeTime(item.createdAt)}</Text>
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
            <Text style={styles.emptyText}>No moderation actions yet.</Text>
          </View>
        }
      />
    </View>
  );
}

function formatAction(action: string): string {
  return action.replace(/_/g, ' ').toLowerCase();
}

function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86_400)}d`;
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

  listContent: { padding: spacing.lg },
  divider: { height: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  action: {
    color: colors.textPrimary,
    fontFamily: 'Menlo',
    fontSize: 12,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  detail: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  reason: { color: colors.textPrimary, fontSize: 12, marginTop: 4, lineHeight: 16 },
  time: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
