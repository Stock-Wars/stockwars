import type { MyBlockRow } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, ShieldOff } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { haptics } from '../../src/lib/haptics';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

/**
 * Settings → Blocked users. Lists every account the viewer has
 * blocked, with the date they were blocked + an inline Unblock
 * button. Reads / writes the same `/api/me/blocks` endpoints that
 * the public profile's Block button uses, so a block from anywhere
 * surfaces here immediately.
 */
export default function BlockedUsersScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();
  const [blocks, setBlocks] = useState<MyBlockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.listMyBlocks();
      setBlocks(res.blocks);
    } catch (err) {
      console.warn('[stockwars] listMyBlocks failed', err);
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

  function confirmUnblock(row: MyBlockRow) {
    haptics.tap();
    Alert.alert(
      `Unblock @${row.username}?`,
      'They will be able to see your stocks and comments again. You can re-block from their profile at any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            if (busyId) return;
            setBusyId(row.id);
            try {
              await api.unblockUser(row.blockedId);
              setBlocks((prev) => prev.filter((b) => b.id !== row.id));
              haptics.success();
            } catch (err) {
              haptics.error();
              Alert.alert('Could not unblock', 'Try again in a moment.');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  }

  if (loading) return <OrbitLoaderScreen />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Blocked users</Text>
        <View style={styles.chromeBtn} />
      </View>

      <FlatList
        data={blocks}
        keyExtractor={(b) => b.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing['2xl'] }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <ShieldOff color={colors.textSecondary} size={28} strokeWidth={2.25} />
            <Text style={styles.emptyText}>You haven't blocked anyone.</Text>
            <Text style={styles.emptySub}>
              Block someone from their profile to hide their stocks and comments from you.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              onPress={() => router.push(`/u/${encodeURIComponent(item.username)}`)}
              style={styles.rowMain}
            >
              <Avatar username={item.username} imageUrl={item.profileImageUrl} size={40} bare />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.rowName} numberOfLines={1}>
                  @{item.username}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  Blocked {relativeTime(item.createdAt)}
                  {item.reason ? ` · ${item.reason}` : ''}
                </Text>
              </View>
            </Pressable>
            <Pressable
              onPress={() => confirmUnblock(item)}
              disabled={busyId === item.id}
              style={({ pressed }) => [
                styles.unblockBtn,
                pressed && busyId !== item.id ? styles.unblockBtnPressed : null,
                busyId === item.id ? styles.unblockBtnBusy : null,
              ]}
            >
              <Text style={styles.unblockBtnText}>Unblock</Text>
            </Pressable>
          </View>
        )}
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
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },

  list: { padding: spacing.lg, gap: 0 },
  divider: { height: spacing.sm },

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
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

  unblockBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.12),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.5),
  },
  unblockBtnPressed: { backgroundColor: withAlpha(colors.primary, 0.18) },
  unblockBtnBusy: { opacity: 0.6 },
  unblockBtnText: { color: colors.primary, fontSize: 13, fontWeight: '700' },

  empty: {
    paddingTop: spacing['3xl'],
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyText: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginTop: spacing.md },
  emptySub: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
});
