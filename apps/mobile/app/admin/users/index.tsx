import {
  type AdminRole,
  type AdminUserListRow,
  ApiError,
  formatDollars,
} from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import {
  Ban,
  ChevronLeft,
  Crown,
  DollarSign,
  Eye,
  Hammer,
  Search,
  User,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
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
 * Admin → Users. Paginated user list with search, plus per-row
 * action sheets to adjust balance, issue a strike, and set the
 * user's admin role. Watchers get 403 on every mutation; we surface
 * that as an alert.
 */
export default function AdminUsersScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();

  const [users, setUsers] = useState<AdminUserListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const debounceHandle = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selected, setSelected] = useState<AdminUserListRow | null>(null);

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

  function refreshOne(updated: Partial<AdminUserListRow> & { id: string }) {
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)));
  }

  if (loading) return <OrbitLoaderScreen />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Users</Text>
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
          <Pressable
            onPress={() => router.push(`/admin/users/${encodeURIComponent(item.id)}` as never)}
            style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.rowHeader}>
                <Text style={styles.rowName} numberOfLines={1}>
                  @{item.username}
                </Text>
                {item.isAdmin ? (
                  <RoleBadge kind="ADMIN" />
                ) : item.isWatcher ? (
                  <RoleBadge kind="WATCHER" />
                ) : null}
                {item.isBanned ? <Pill text="banned" tone="danger" /> : null}
              </View>
              <Text style={styles.rowSub} numberOfLines={1}>
                {formatDollars(item.cashBalanceCents, { compact: true })} · {item.strikes} strike
                {item.strikes === 1 ? '' : 's'} · {item.email ?? 'no email'}
              </Text>
            </View>
          </Pressable>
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

      <UserActionsSheet
        user={selected}
        onClose={() => setSelected(null)}
        onChanged={refreshOne}
        onViewProfile={(username) => {
          setSelected(null);
          router.push(`/u/${encodeURIComponent(username)}`);
        }}
      />
    </View>
  );
}

function UserActionsSheet({
  user,
  onClose,
  onChanged,
  onViewProfile,
}: {
  user: AdminUserListRow | null;
  onClose: () => void;
  onChanged: (next: Partial<AdminUserListRow> & { id: string }) => void;
  onViewProfile: (username: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const api = useApi();
  const [mode, setMode] = useState<'idle' | 'adjust' | 'strike' | 'role'>('idle');
  const [amountInput, setAmountInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [evidenceInput, setEvidenceInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) {
      setMode('idle');
      setAmountInput('');
      setReasonInput('');
      setEvidenceInput('');
    }
  }, [user]);

  if (!user) return null;

  async function submitAdjust() {
    if (!user) return;
    const parsed = Number.parseFloat(amountInput);
    if (Number.isNaN(parsed) || parsed === 0) {
      Alert.alert('Invalid amount', 'Enter a positive or negative dollar value.');
      return;
    }
    if (!reasonInput.trim()) {
      Alert.alert('Reason required', 'Tell future-you why you adjusted this balance.');
      return;
    }
    setBusy(true);
    try {
      const cents = BigInt(Math.round(parsed * 100));
      const res = await api.adminAdjustBalance(user.id, {
        amountCents: cents.toString(),
        reason: reasonInput.trim(),
      });
      onChanged({ id: user.id, cashBalanceCents: res.balanceCents });
      onClose();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitStrike() {
    if (!user) return;
    if (!reasonInput.trim()) {
      Alert.alert('Reason required', 'A strike needs a written reason.');
      return;
    }
    setBusy(true);
    try {
      await api.adminIssueStrike(user.id, {
        reason: reasonInput.trim(),
        evidence: evidenceInput.trim() || null,
      });
      onChanged({ id: user.id, strikes: user.strikes + 1 });
      onClose();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function setRole(role: AdminRole) {
    if (!user) return;
    setBusy(true);
    try {
      await api.adminSetUserRole(user.id, { role });
      onChanged({
        id: user.id,
        isAdmin: role === 'ADMIN',
        isWatcher: role === 'WATCHER',
      });
      onClose();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible={Boolean(user)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
        >
          <View style={styles.dragHandle} />
          <Text style={styles.sheetTitle}>@{user.username}</Text>
          <Text style={styles.sheetSub}>
            {formatDollars(user.cashBalanceCents)} · {user.strikes} strike
            {user.strikes === 1 ? '' : 's'} · joined {new Date(user.createdAt).toLocaleDateString()}
          </Text>

          {mode === 'idle' ? (
            <View style={{ gap: spacing.sm }}>
              <SheetButton
                icon={Eye}
                label="View public profile"
                onPress={() => onViewProfile(user.username)}
              />
              <SheetButton
                icon={DollarSign}
                label="Adjust balance"
                onPress={() => setMode('adjust')}
              />
              <SheetButton icon={Ban} label="Issue strike" onPress={() => setMode('strike')} />
              <SheetButton
                icon={user.isAdmin ? Crown : user.isWatcher ? Eye : User}
                label={`Role: ${user.isAdmin ? 'Admin' : user.isWatcher ? 'Watcher' : 'None'}`}
                onPress={() => setMode('role')}
              />
            </View>
          ) : null}

          {mode === 'adjust' ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={styles.fieldLabel}>Amount (dollars; negative debits)</Text>
              <TextInput
                value={amountInput}
                onChangeText={setAmountInput}
                placeholder="e.g. -1000 or 500"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
                keyboardType="numbers-and-punctuation"
              />
              <Text style={styles.fieldLabel}>Reason</Text>
              <TextInput
                value={reasonInput}
                onChangeText={setReasonInput}
                placeholder="e.g. Refund duplicate purchase"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <View style={styles.actions}>
                <Pressable onPress={() => setMode('idle')} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Back</Text>
                </Pressable>
                <Pressable
                  onPress={() => void submitAdjust()}
                  disabled={busy}
                  style={[styles.primaryBtn, busy ? styles.btnDisabled : null]}
                >
                  {busy ? (
                    <StockWarsDots size="md" tone="onLime" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Apply</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {mode === 'strike' ? (
            <View style={{ gap: spacing.sm }}>
              <Text style={styles.fieldLabel}>Reason (required)</Text>
              <TextInput
                value={reasonInput}
                onChangeText={setReasonInput}
                placeholder="e.g. Harassing comment after warning"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>Evidence (optional)</Text>
              <TextInput
                value={evidenceInput}
                onChangeText={setEvidenceInput}
                placeholder="Comment id, stock id, screenshot URL…"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <View style={styles.actions}>
                <Pressable onPress={() => setMode('idle')} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Back</Text>
                </Pressable>
                <Pressable
                  onPress={() => void submitStrike()}
                  disabled={busy}
                  style={[styles.primaryBtn, styles.dangerBtn, busy ? styles.btnDisabled : null]}
                >
                  {busy ? (
                    <StockWarsDots size="md" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Issue strike</Text>
                  )}
                </Pressable>
              </View>
            </View>
          ) : null}

          {mode === 'role' ? (
            <View style={{ gap: spacing.sm }}>
              <SheetButton icon={Crown} label="Make admin" onPress={() => void setRole('ADMIN')} />
              <SheetButton
                icon={Eye}
                label="Make watcher"
                onPress={() => void setRole('WATCHER')}
              />
              <SheetButton icon={User} label="Strip role" onPress={() => void setRole('NONE')} />
              <Pressable onPress={() => setMode('idle')} style={styles.secondaryBtn}>
                <Text style={styles.secondaryBtnText}>Back</Text>
              </Pressable>
            </View>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function surfaceMutationError(err: unknown) {
  if (err instanceof ApiError && err.status === 403) {
    Alert.alert('Read-only', "Watchers can't mutate. Hand off to an admin.");
  } else {
    Alert.alert('Could not save', 'Try again, or use the web admin.');
  }
}

function SheetButton({
  icon: Icon,
  label,
  onPress,
}: {
  icon: typeof Crown;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.sheetBtn, pressed ? styles.sheetBtnPressed : null]}
    >
      <Icon color={colors.textPrimary} size={16} strokeWidth={2.25} />
      <Text style={styles.sheetBtnText}>{label}</Text>
    </Pressable>
  );
}

function Pill({ text, tone }: { text: string; tone: 'danger' | 'primary' }) {
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: withAlpha(tone === 'danger' ? colors.danger : colors.primary, 0.18),
          borderColor: withAlpha(tone === 'danger' ? colors.danger : colors.primary, 0.5),
        },
      ]}
    >
      <Text
        style={[styles.pillText, { color: tone === 'danger' ? colors.danger : colors.primary }]}
      >
        {text}
      </Text>
    </View>
  );
}

function RoleBadge({ kind: role }: { kind: 'ADMIN' | 'WATCHER' }) {
  return (
    <View style={styles.pill}>
      {role === 'ADMIN' ? (
        <Hammer color={colors.primary} size={10} strokeWidth={2.5} />
      ) : (
        <Eye color={colors.primary} size={10} strokeWidth={2.5} />
      )}
      <Text style={[styles.pillText, { color: colors.primary }]}>{role.toLowerCase()}</Text>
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
  },
  rowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
    backgroundColor: withAlpha(colors.primary, 0.12),
    borderColor: withAlpha(colors.primary, 0.4),
  },
  pillText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  footerLoader: { paddingVertical: spacing.lg, alignItems: 'center' },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
  },
  sheetTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing.xs },
  sheetSub: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary },

  sheetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sheetBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  sheetBtnText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },

  fieldLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  input: {
    minHeight: 44,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.textPrimary,
    fontSize: 14,
  },

  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtn: { backgroundColor: colors.danger },
  primaryBtnText: { color: colors.background, fontWeight: '800' },
  btnDisabled: { opacity: 0.6 },
  secondaryBtn: {
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: colors.textPrimary, fontWeight: '700' },
});
