import type { ClanDTO, ClanListEntry, ClanRole } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, Crown, Lock, Plus, Search, Users } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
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
import { ClanAvatar } from '../../src/components/ClanAvatar';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { VipPromptModal } from '../../src/components/VipPromptModal';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; clans: ClanListEntry[]; myClan: ClanDTO | null; myRole: ClanRole | null }
  | { kind: 'error'; message: string };

/**
 * Clans landing screen. Two layouts depending on the viewer:
 *   - In a clan → big "Your clan" card at the top with the clan
 *     name, member count, and a stub for chat (full clan-chat is a
 *     future port).
 *   - Not in a clan → searchable list of public clans + a lime CTA
 *     to launch one (VIP-only; non-VIP gets the VipPromptModal).
 *
 * Mobile doesn't expose the full clan-chat surface yet — that's
 * a few hundred lines of socket plumbing + message rendering. The
 * "Open chat" / "Manage" rows route to the web equivalent via the
 * in-app browser for now, so the experience is end-to-end usable.
 */
export default function ClansScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const session = useSession();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [vipPromptOpen, setVipPromptOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [listRes, mineRes] = await Promise.all([
        api.listClans({ visibility: 'PUBLIC', limit: 30 }),
        api.myClan().catch(() => ({ clan: null, role: null }) as { clan: null; role: null }),
      ]);
      setState({
        kind: 'ready',
        clans: listRes.clans,
        myClan: mineRes.clan,
        myRole: mineRes.role,
      });
    } catch (err) {
      console.error('[stockwars] clans load failed', err);
      setState({ kind: 'error', message: 'Could not load clans.' });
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

  if (state.kind === 'loading') {
    return <OrbitLoaderScreen />;
  }
  if (state.kind === 'error') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={onBack} />
        <View style={styles.center}>
          <Text style={styles.errorText}>{state.message}</Text>
        </View>
      </View>
    );
  }

  const { clans, myClan, myRole } = state;
  const isVip = session.state.kind === 'ready' ? session.state.user.isVip : false;
  const filtered = search.trim()
    ? clans.filter(
        (c) =>
          c.name.toLowerCase().includes(search.toLowerCase()) ||
          c.slug.toLowerCase().includes(search.toLowerCase()),
      )
    : clans;

  function handleCreate() {
    if (!isVip) {
      setVipPromptOpen(true);
      return;
    }
    Alert.alert(
      'Create a clan',
      'Clan creation lives on the web for now — open Stock Wars in your browser and head to Clans.',
    );
  }

  async function handleJoin(clanId: string) {
    try {
      await api.joinClan(clanId);
      await load();
    } catch (err) {
      console.error('[stockwars] clan join failed', err);
      Alert.alert('Could not join', 'You may need to be invited, or the clan is full.');
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome onBack={onBack} />
      <FlatList
        data={filtered}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.h1}>Clans</Text>
            <Text style={styles.heroCopy}>
              Private VIP groups with their own roster, chat, and scoped stocks.
            </Text>

            {myClan ? (
              <MyClanCard clan={myClan} role={myRole} />
            ) : (
              <View style={styles.createBlock}>
                <Pressable
                  onPress={handleCreate}
                  style={({ pressed }) => [
                    styles.createBtn,
                    pressed ? styles.createBtnPressed : null,
                  ]}
                >
                  {isVip ? (
                    <Plus color={colors.background} size={18} strokeWidth={2.5} />
                  ) : (
                    <Crown color={colors.background} size={18} strokeWidth={2.5} />
                  )}
                  <Text style={styles.createBtnText}>
                    {isVip ? 'Create a clan' : 'Unlock clans with VIP'}
                  </Text>
                </Pressable>
              </View>
            )}

            <View style={styles.searchBox}>
              <Search size={14} color={colors.textSecondary} strokeWidth={2.25} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search clans by name…"
                placeholderTextColor={colors.textSecondary}
                style={styles.searchInput}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>
            <Text style={styles.sectionLabel}>Public clans</Text>
          </View>
        }
        renderItem={({ item }) => (
          <ClanRow
            clan={item}
            disabled={Boolean(myClan)}
            onPress={() => router.push(`/clans/${encodeURIComponent(item.slug)}`)}
            onJoin={() => void handleJoin(item.id)}
          />
        )}
        ItemSeparatorComponent={() => <View style={{ height: spacing.xs }} />}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No public clans yet.</Text>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      />
      <VipPromptModal visible={vipPromptOpen} onClose={() => setVipPromptOpen(false)} />
    </View>
  );
}

function MyClanCard({ clan, role }: { clan: ClanDTO; role: ClanRole | null }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(`/clans/${encodeURIComponent(clan.slug)}`)}
      style={({ pressed }) => [styles.myClanCard, pressed ? styles.myClanCardPressed : null]}
    >
      <View style={styles.myClanHeader}>
        {clan.imageUrl ? (
          <ClanAvatar imageUrl={clan.imageUrl} name={clan.name} size={48} />
        ) : (
          <View style={styles.myClanIcon}>
            {clan.visibility === 'INVITE_ONLY' ? (
              <Lock color={colors.background} size={18} strokeWidth={2.5} />
            ) : (
              <Users color={colors.background} size={18} strokeWidth={2.5} />
            )}
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.dim}>Your clan{role ? ` · ${role.toLowerCase()}` : ''}</Text>
          <Text style={styles.myClanName} numberOfLines={1}>
            {clan.name}
          </Text>
          <Text style={styles.myClanMeta}>
            {clan.memberCount} member{clan.memberCount === 1 ? '' : 's'}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function ClanRow({
  clan,
  onPress,
  onJoin,
  disabled,
}: {
  clan: ClanListEntry;
  onPress: () => void;
  onJoin: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      {clan.imageUrl ? (
        <ClanAvatar imageUrl={clan.imageUrl} name={clan.name} size={44} />
      ) : (
        <View style={styles.rowIcon}>
          {clan.visibility === 'INVITE_ONLY' ? (
            <Lock color={colors.textSecondary} size={18} strokeWidth={2.25} />
          ) : (
            <Users color={colors.textSecondary} size={18} strokeWidth={2.25} />
          )}
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowName} numberOfLines={1}>
          {clan.name}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {clan.memberCount} member{clan.memberCount === 1 ? '' : 's'} · {clan.stocksCount} stock
          {clan.stocksCount === 1 ? '' : 's'}
        </Text>
      </View>
      {clan.visibility === 'PUBLIC' && !disabled ? (
        <Pressable
          onPress={onJoin}
          style={({ pressed }) => [styles.joinBtn, pressed ? styles.joinBtnPressed : null]}
        >
          <Text style={styles.joinBtnText}>Join</Text>
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function TopChrome({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn}>
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle}>Clans</Text>
      <View style={styles.chromeBtn} />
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

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary },

  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing['2xl'] },
  header: { gap: spacing.md, paddingTop: spacing.lg },
  h1: { color: colors.textPrimary, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  heroCopy: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },

  createBlock: {},
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    minHeight: 48,
  },
  createBtnPressed: { opacity: 0.9 },
  createBtnText: { color: colors.background, fontWeight: '800', fontSize: 15 },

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

  sectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },

  myClanCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  myClanCardPressed: { opacity: 0.95 },
  myClanHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  myClanIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.background, 0.2),
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.background,
    opacity: 0.7,
  },
  myClanName: { color: colors.background, fontSize: 22, fontWeight: '800', marginTop: 2 },
  myClanMeta: { color: colors.background, fontSize: 12, marginTop: 2, opacity: 0.8 },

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
  rowPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowName: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  rowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  joinBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  joinBtnPressed: { opacity: 0.85 },
  joinBtnText: { color: colors.background, fontWeight: '800', fontSize: 12 },

  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
