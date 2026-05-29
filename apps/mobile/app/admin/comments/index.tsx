import { ApiError, type ModCommentRow } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, Gavel, Search, Trash2 } from 'lucide-react-native';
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
 * Admin → Comments. Recent comments across all stocks with two
 * primary actions: soft-delete the comment and time-bound comment
 * ban the author. Same endpoints the web admin uses.
 */
export default function AdminCommentsScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();

  const [rows, setRows] = useState<ModCommentRow[]>([]);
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
      const res = await api.adminListComments({ limit: 50, q: debouncedQ || undefined });
      setRows(res.rows);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListComments failed', err);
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
      const res = await api.adminListComments({ limit: 50, q: debouncedQ || undefined, cursor });
      setRows((prev) => [...prev, ...res.rows]);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListComments more failed', err);
    } finally {
      setLoadingMore(false);
    }
  }

  function confirmDelete(c: ModCommentRow) {
    Alert.alert('Delete comment?', `"${c.body.slice(0, 80)}${c.body.length > 80 ? '…' : ''}"`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void deleteComment(c) },
    ]);
  }

  async function deleteComment(c: ModCommentRow) {
    if (actingId) return;
    setActingId(c.id);
    try {
      await api.deleteComment(c.stock.id, c.id);
      setRows((prev) =>
        prev.map((r) => (r.id === c.id ? { ...r, deletedAt: new Date().toISOString() } : r)),
      );
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setActingId(null);
    }
  }

  function openPunishmentMenu(c: ModCommentRow) {
    Alert.alert(
      `Punish @${c.user.username}?`,
      'Pick a follow-up action. Strikes auto-escalate to a ban at three; full bans skip the escalator.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Issue strike', onPress: () => void issueStrike(c) },
        { text: 'Ban 24h', onPress: () => void banUser(c, 1) },
        { text: 'Ban 7d', onPress: () => void banUser(c, 7) },
        { text: 'Ban forever', style: 'destructive', onPress: () => void banUser(c, null) },
      ],
    );
  }

  async function issueStrike(c: ModCommentRow) {
    if (actingId) return;
    setActingId(`punish:${c.id}`);
    try {
      await api.adminIssueStrike(c.user.id, {
        reason: `mobile admin: comment "${c.body.slice(0, 60)}${c.body.length > 60 ? '…' : ''}"`,
      });
      Alert.alert('Strike issued', `@${c.user.username} now has another active strike.`);
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setActingId(null);
    }
  }

  async function banUser(c: ModCommentRow, days: number | null) {
    if (actingId) return;
    setActingId(`punish:${c.id}`);
    try {
      const res = await api.adminBanUser(c.user.id, {
        reason: `mobile admin: comment punishment${days ? ` (${days}d)` : ' (permanent)'}`,
        days,
      });
      // Mark every row from this user as banned account-wide.
      setRows((prev) =>
        prev.map((r) =>
          r.user.id === c.user.id
            ? {
                ...r,
                user: { ...r.user, commentBannedUntil: res.user.activeBanUntil },
              }
            : r,
        ),
      );
    } catch (err) {
      surfaceMutationError(err);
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
        <Text style={styles.chromeTitle}>Comments</Text>
        <View style={styles.chromeBtn} />
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search comments, @username, or $ticker…"
            placeholderTextColor={colors.textSecondary}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>

      <FlatList
        data={rows}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => (
          <View style={[styles.row, item.deletedAt ? styles.rowDeleted : null]}>
            <View style={styles.rowHeader}>
              <Pressable
                onPress={() => router.push(`/u/${encodeURIComponent(item.user.username)}`)}
                hitSlop={6}
              >
                <Text style={styles.user}>@{item.user.username}</Text>
              </Pressable>
              <Text style={styles.context}>· ${item.stock.ticker}</Text>
              <Text style={styles.time}>{relativeTime(item.createdAt)}</Text>
            </View>
            <Text
              style={[styles.body, item.deletedAt ? styles.bodyStrike : null]}
              numberOfLines={5}
            >
              {item.body}
            </Text>
            {item.deletedAt ? (
              <Text style={styles.deletedStamp}>deleted {relativeTime(item.deletedAt)}</Text>
            ) : null}
            {item.user.commentBannedUntil ? (
              <Text style={styles.bannedStamp}>
                user comment-banned until {new Date(item.user.commentBannedUntil).toLocaleString()}
              </Text>
            ) : null}
            {!item.deletedAt ? (
              <View style={styles.actions}>
                <Pressable
                  onPress={() => confirmDelete(item)}
                  disabled={actingId === item.id}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    pressed && actingId !== item.id ? styles.actionBtnPressed : null,
                  ]}
                >
                  {actingId === item.id ? (
                    <StockWarsDots size="sm" />
                  ) : (
                    <>
                      <Trash2 color={colors.danger} size={14} strokeWidth={2.25} />
                      <Text style={[styles.actionText, { color: colors.danger }]}>Delete</Text>
                    </>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => openPunishmentMenu(item)}
                  disabled={actingId === `punish:${item.id}`}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    pressed && actingId !== `punish:${item.id}` ? styles.actionBtnPressed : null,
                  ]}
                >
                  {actingId === `punish:${item.id}` ? (
                    <StockWarsDots size="sm" />
                  ) : (
                    <>
                      <Gavel color={colors.textPrimary} size={14} strokeWidth={2.25} />
                      <Text style={styles.actionText}>Punish</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : null}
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
              {debouncedQ ? `No comments match "${debouncedQ}".` : 'No comments yet.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

function surfaceMutationError(err: unknown) {
  if (err instanceof ApiError && err.status === 403) {
    Alert.alert('Read-only', "Watchers can't mutate. Hand off to an admin.");
  } else {
    Alert.alert('Could not save', 'Try again.');
  }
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
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
  },
  rowDeleted: { opacity: 0.6 },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'wrap' },
  user: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  context: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary },
  time: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginLeft: 'auto' },
  body: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
  bodyStrike: { textDecorationLine: 'line-through' },
  deletedStamp: { fontFamily: 'Menlo', fontSize: 11, color: colors.danger, fontWeight: '700' },
  bannedStamp: { fontFamily: 'Menlo', fontSize: 11, color: colors.goldAccent, fontWeight: '700' },

  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
    minHeight: 32,
  },
  actionBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  actionText: { color: colors.textPrimary, fontWeight: '700', fontSize: 12 },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
