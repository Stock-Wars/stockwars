import { type AdminRole, type AdminUserListRow, ApiError } from '@stockwars/api-client';
import { Stack } from 'expo-router';
import { ChevronLeft, Crown, Eye, Search, ShieldOff } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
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
 * Admin → Promotion. Single-purpose screen for assigning admin roles
 * (NONE / WATCHER / ADMIN) in bulk. Lists every user with a search
 * box; each row shows three tappable role chips that fire
 * `adminSetUserRole` inline — no modal, no detail page navigation.
 *
 * Watchers get 403 on the mutation; we surface that as an alert.
 */
export default function AdminPromotionScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();

  const [users, setUsers] = useState<AdminUserListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceHandle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (debounceHandle.current) clearTimeout(debounceHandle.current);
    debounceHandle.current = setTimeout(() => setDebouncedQ(search), 250);
    return () => {
      if (debounceHandle.current) clearTimeout(debounceHandle.current);
    };
  }, [search]);

  const load = useCallback(async () => {
    try {
      const res = await api.adminListUsers({ limit: 50, q: debouncedQ || undefined });
      setUsers(res.users);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListUsers failed', err);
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
      const res = await api.adminListUsers({ limit: 50, q: debouncedQ || undefined, cursor });
      setUsers((prev) => [...prev, ...res.users]);
      setCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] adminListUsers more failed', err);
    } finally {
      setLoadingMore(false);
    }
  }

  async function setRole(user: AdminUserListRow, role: AdminRole) {
    if (busyId) return;
    const current = currentRole(user);
    if (current === role) return;
    setBusyId(user.id);
    try {
      const res = await api.adminSetUserRole(user.id, { role });
      setUsers((prev) =>
        prev.map((u) =>
          u.id === user.id ? { ...u, isAdmin: res.user.isAdmin, isWatcher: res.user.isWatcher } : u,
        ),
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        Alert.alert('Read-only', "Watchers can't change roles.");
      } else {
        Alert.alert('Could not update', 'Try again, or use the web admin.');
      }
    } finally {
      setBusyId(null);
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
        <Text style={styles.chromeTitle}>Promotion</Text>
        <View style={styles.chromeBtn} />
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by username or email…"
            placeholderTextColor={colors.textSecondary}
            style={styles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        renderItem={({ item }) => (
          <UserRow
            user={item}
            busy={busyId === item.id}
            onSet={(role) => void setRole(item, role)}
          />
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
              {debouncedQ ? `No users match "${debouncedQ}".` : 'No users.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

function UserRow({
  user,
  busy,
  onSet,
}: {
  user: AdminUserListRow;
  busy: boolean;
  onSet: (role: AdminRole) => void;
}) {
  const current = currentRole(user);
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowName} numberOfLines={1}>
          @{user.username}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {ROLE_LABEL[current]}
          {user.isBanned ? ' · banned' : ''}
          {user.email ? ` · ${user.email}` : ''}
        </Text>
      </View>
      <View style={styles.chips}>
        <RoleChip
          icon={ShieldOff}
          label="None"
          active={current === 'NONE'}
          busy={busy}
          onPress={() => onSet('NONE')}
        />
        <RoleChip
          icon={Eye}
          label="Watch"
          active={current === 'WATCHER'}
          busy={busy}
          onPress={() => onSet('WATCHER')}
        />
        <RoleChip
          icon={Crown}
          label="Admin"
          active={current === 'ADMIN'}
          busy={busy}
          onPress={() => onSet('ADMIN')}
          tone="primary"
        />
      </View>
    </View>
  );
}

function RoleChip({
  icon: Icon,
  label,
  active,
  busy,
  onPress,
  tone = 'neutral',
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  busy: boolean;
  onPress: () => void;
  tone?: 'neutral' | 'primary';
}) {
  const isLime = tone === 'primary' && active;
  return (
    <Pressable
      onPress={busy ? undefined : onPress}
      style={({ pressed }) => [
        styles.chip,
        active ? (isLime ? styles.chipPrimary : styles.chipActive) : null,
        pressed && !busy ? styles.chipPressed : null,
        busy ? styles.chipDisabled : null,
      ]}
    >
      <Icon
        color={isLime ? colors.background : active ? colors.primary : colors.textSecondary}
        size={12}
        strokeWidth={2.25}
      />
      <Text
        style={[
          styles.chipText,
          active ? (isLime ? styles.chipTextDark : styles.chipTextActive) : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function currentRole(u: AdminUserListRow): AdminRole {
  if (u.isAdmin) return 'ADMIN';
  if (u.isWatcher) return 'WATCHER';
  return 'NONE';
}

const ROLE_LABEL: Record<AdminRole, string> = {
  NONE: 'No admin access',
  WATCHER: 'Watcher (read-only)',
  ADMIN: 'Full admin',
};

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
    gap: spacing.sm,
  },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },

  chips: { flexDirection: 'row', gap: spacing.xs },
  chip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
  },
  chipActive: {
    borderColor: withAlpha(colors.primary, 0.6),
    backgroundColor: withAlpha(colors.primary, 0.1),
  },
  chipPrimary: { borderColor: colors.primary, backgroundColor: colors.primary },
  chipPressed: { opacity: 0.85 },
  chipDisabled: { opacity: 0.6 },
  chipText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  chipTextActive: { color: colors.primary },
  chipTextDark: { color: colors.background },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
