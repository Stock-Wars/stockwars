import type { ClanDTO, ClanMemberDTO, ClanRole, DiscoveryItem } from '@stockwars/api-client';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Lock, LogOut, Users } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { ClanAvatar } from '../../src/components/ClanAvatar';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { StockCard } from '../../src/components/StockCard';
import { StyledUsername } from '../../src/components/StyledUsername';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

type State =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      clan: ClanDTO;
      viewer: { isMember: boolean; role: ClanRole | null; hasPendingInvite: boolean };
      members: ClanMemberDTO[];
      stocks: DiscoveryItem[];
    }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string };

/**
 * Clan detail screen. Fetches the clan + member roster + scoped
 * stocks. Join / leave for public clans is wired; chat lives on the
 * web for now and the "Open chat" row routes through the in-app
 * browser (clan-chat is a few hundred lines of socket plumbing
 * deferred to a follow-up).
 */
export default function ClanDetailScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const onBack = useSafeBack();
  const api = useApi();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    try {
      const main = await api.getClan(slug);
      const [members, stocks] = await Promise.all([
        api.getClanMembers(main.clan.id).catch(() => ({ members: [] as ClanMemberDTO[] })),
        api.getClanStocks(main.clan.id).catch(() => ({ items: [] as DiscoveryItem[] })),
      ]);
      setState({
        kind: 'ready',
        clan: main.clan,
        viewer: main.viewer,
        members: members.members,
        stocks: stocks.items,
      });
    } catch (err) {
      console.error('[stockwars] clan detail load failed', err);
      setState({ kind: 'error', message: 'Could not load this clan.' });
    }
  }, [api, slug]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleJoin() {
    if (state.kind !== 'ready') return;
    setBusy(true);
    try {
      await api.joinClan(state.clan.id);
      await load();
    } catch (err) {
      console.error('[stockwars] join failed', err);
      Alert.alert('Could not join', 'This clan may be invite-only or full.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    Alert.alert(
      'Leave clan?',
      'Your clan-scoped stocks will be liquidated and your role removed.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await api.leaveClan();
              router.replace('/clans');
            } catch (err) {
              console.error('[stockwars] leave failed', err);
              Alert.alert('Could not leave', 'Try again in a moment.');
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  if (state.kind === 'loading') {
    return <OrbitLoaderScreen />;
  }

  if (state.kind === 'not_found' || state.kind === 'error') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={onBack} title="Clan" />
        <View style={styles.center}>
          <Text style={styles.errorText}>
            {state.kind === 'not_found' ? "That clan doesn't exist." : state.message}
          </Text>
        </View>
      </View>
    );
  }

  const { clan, viewer, members, stocks } = state;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome onBack={onBack} title={clan.name} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          {clan.imageUrl ? (
            <ClanAvatar imageUrl={clan.imageUrl} name={clan.name} size={72} />
          ) : (
            <View style={styles.heroIcon}>
              {clan.visibility === 'INVITE_ONLY' ? (
                <Lock color={colors.background} size={22} strokeWidth={2.5} />
              ) : (
                <Users color={colors.background} size={22} strokeWidth={2.5} />
              )}
            </View>
          )}
          <Text style={styles.heroName}>{clan.name}</Text>
          {clan.description ? <Text style={styles.heroDesc}>{clan.description}</Text> : null}
          <Text style={styles.heroMeta}>
            {clan.memberCount} member{clan.memberCount === 1 ? '' : 's'} ·{' '}
            {clan.visibility === 'INVITE_ONLY' ? 'invite-only' : 'public'}
          </Text>
        </View>

        <View style={styles.actions}>
          {viewer.isMember ? (
            <Pressable
              onPress={handleLeave}
              disabled={busy}
              style={({ pressed }) => [
                styles.leaveBtn,
                pressed && !busy ? styles.leaveBtnPressed : null,
              ]}
            >
              <LogOut color={colors.danger} size={16} strokeWidth={2.25} />
              <Text style={styles.leaveBtnText}>Leave clan</Text>
            </Pressable>
          ) : clan.visibility === 'PUBLIC' ? (
            <Pressable
              onPress={handleJoin}
              disabled={busy}
              style={({ pressed }) => [
                styles.joinBtn,
                pressed && !busy ? styles.joinBtnPressed : null,
              ]}
            >
              <Text style={styles.joinBtnText}>Join clan</Text>
            </Pressable>
          ) : viewer.hasPendingInvite ? (
            <Pressable
              onPress={handleJoin}
              disabled={busy}
              style={({ pressed }) => [
                styles.joinBtn,
                pressed && !busy ? styles.joinBtnPressed : null,
              ]}
            >
              <Text style={styles.joinBtnText}>Accept invite</Text>
            </Pressable>
          ) : (
            <View style={styles.lockedNotice}>
              <Lock color={colors.textSecondary} size={14} strokeWidth={2.25} />
              <Text style={styles.lockedText}>Invite-only — ask a member.</Text>
            </View>
          )}
        </View>

        <Text style={styles.sectionLabel}>Members ({members.length})</Text>
        <View style={styles.membersCard}>
          {members.length === 0 ? (
            <Text style={styles.emptyCopy}>No members yet.</Text>
          ) : (
            members.slice(0, 20).map((m, idx) => (
              <View
                key={m.userId}
                style={[
                  styles.memberRow,
                  idx === members.length - 1 || idx === 19 ? null : styles.memberRowDivider,
                ]}
              >
                <Avatar username={m.username} imageUrl={m.profileImageUrl} size={32} bare />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <StyledUsername
                    username={m.username}
                    cosmetics={m}
                    style={styles.memberName}
                    numberOfLines={1}
                  />
                  <Text style={styles.memberSub}>{m.role.toLowerCase()}</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {stocks.length > 0 ? (
          <>
            <Text style={styles.sectionLabel}>Clan stocks</Text>
            <View style={{ gap: spacing.sm }}>
              {stocks.map((s) => (
                <StockCard key={s.stockId} item={s} />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

function TopChrome({ onBack, title }: { onBack: () => void; title: string }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn}>
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle} numberOfLines={1}>
        {title}
      </Text>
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
  chromeTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
  },

  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary },

  hero: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.xs,
  },
  heroIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  heroName: { color: colors.textPrimary, fontSize: 26, fontWeight: '800', textAlign: 'center' },
  heroDesc: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: 4,
  },
  heroMeta: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    marginTop: 6,
  },

  actions: { gap: spacing.sm },
  joinBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinBtnPressed: { opacity: 0.9 },
  joinBtnText: { color: colors.background, fontWeight: '800', fontSize: 15 },

  leaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.danger, 0.5),
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  leaveBtnPressed: { backgroundColor: withAlpha(colors.danger, 0.08) },
  leaveBtnText: { color: colors.danger, fontWeight: '700', fontSize: 14 },

  lockedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
  },
  lockedText: { color: colors.textSecondary, fontSize: 13 },

  sectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },

  membersCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 52,
  },
  memberRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  memberName: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  memberSub: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  emptyCopy: { color: colors.textSecondary, fontSize: 13, padding: spacing.md },
});
