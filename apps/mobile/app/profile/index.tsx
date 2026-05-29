import type { PublicProfile } from '@stockwars/api-client';
import { formatDollars } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import {
  ChevronLeft,
  Settings as SettingsIcon,
  Share2,
  ShieldAlert,
  TriangleAlert,
  UserPlus,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EditableAvatar } from '../../src/components/EditableAvatar';
import { MonthlyStocksBar } from '../../src/components/MonthlyStocksBar';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { ProfileStatsRow } from '../../src/components/ProfileStatsRow';
import { ShareButton } from '../../src/components/ShareButton';
import { StyledUsername } from '../../src/components/StyledUsername';
import { VipPromptModal } from '../../src/components/VipPromptModal';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
import { siteOrigin } from '../../src/lib/site-origin';
// useClerk used to live here for the sign-out flow; now that lives
// exclusively in /settings, so the import isn't needed.
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

/**
 * Own-profile screen, /profile. Reached by tapping the avatar in the
 * shared Header (Phase 2 pulled Profile out of the tab bar). Rebuilt
 * to mirror apps/web's profile hero — avatar + handle + joined date,
 * NET WORTH banner, three-stat divider row (P&L this week / Stocks
 * created / Trades made), monthly-stocks usage bar — and to surface
 * Settings + Sign out as first-class affordances rather than buried
 * row taps.
 *
 * Reads /api/me from the SessionProvider (cash + monthlyStocks +
 * cosmetics) AND /api/public/users/<me.username> for the rich stats
 * (weekly P&L, stocksCreated, tradesMade, prestige badges). Same
 * two-call shape web uses for its own profile page.
 */
export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const { state, reload } = useSession();
  const api = useApi();

  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [publicLoading, setPublicLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [vipPromptOpen, setVipPromptOpen] = useState(false);

  const username = state.kind === 'ready' ? state.user.username : null;

  const loadPublic = useCallback(async () => {
    if (!username) return;
    setPublicLoading(true);
    try {
      const res = await api.publicProfile(username);
      setPublicProfile(res);
    } catch (err) {
      console.warn('[stockwars] own publicProfile load failed', err);
    } finally {
      setPublicLoading(false);
    }
  }, [api, username]);

  useEffect(() => {
    void loadPublic();
  }, [loadPublic]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([reload(), loadPublic()]);
    } finally {
      setRefreshing(false);
    }
  }

  const isLoading =
    state.kind === 'loading' || (state.kind === 'ready' && !publicProfile && publicLoading);
  if (isLoading) {
    return <OrbitLoaderScreen />;
  }

  if (state.kind === 'error' || state.kind === 'unauthed') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={onBack} />
        <View style={styles.errorBody}>
          <Text style={styles.errorTitle}>
            {state.kind === 'error' ? state.message : 'Sign in to view your profile.'}
          </Text>
          <Pressable style={styles.retryBtn} onPress={reload}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (state.kind !== 'ready') return null;
  const { user } = state;
  const isGuest = user.accountClaimedAt === null;
  const joined = new Date(user.createdAt).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const weeklyPnl = publicProfile ? BigInt(publicProfile.stats.weeklyRealizedPnlCents) : 0n;
  const weeklyPositive = weeklyPnl >= 0n;
  const netWorthCents = publicProfile?.stats.netWorthCents ?? user.cashBalance;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome onBack={onBack} shareProfile={{ username: user.username, netWorthCents }} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {isGuest ? (
          <Pressable
            style={({ pressed }) => [styles.claimCard, pressed ? { opacity: 0.94 } : null]}
            onPress={() => router.push('/auth/sign-up')}
            accessibilityRole="button"
          >
            <Text style={styles.claimTitle}>Sign up to save your progress</Text>
            <Text style={styles.claimCopy}>
              Lock in your balance, stocks, and streak so you don't lose them when you switch
              devices.
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.heroCard}>
          <EditableAvatar
            username={user.username}
            imageUrl={user.profileImageUrl}
            isVip={user.isVip}
            onUploaded={(url) => {
              setPublicProfile((prev) => (prev ? { ...prev, profileImageUrl: url } : prev));
              void reload();
            }}
            onLockedTap={() => setVipPromptOpen(true)}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <StyledUsername
              username={user.username}
              cosmetics={user}
              style={styles.heroHandle}
              numberOfLines={1}
            />
            <Text style={styles.heroJoined}>Joined {joined}</Text>
          </View>
        </View>

        <View style={styles.netWorthCard}>
          <Text style={styles.dim}>Net worth</Text>
          <Text
            style={styles.netWorthValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            accessibilityLabel={`Net worth ${formatDollars(netWorthCents)}`}
          >
            {formatDollars(netWorthCents)}
          </Text>
          <Text style={styles.netWorthSub}>
            cash{' '}
            <Text style={styles.netWorthSubMono}>
              {formatDollars(user.cashBalance, { compact: true })}
            </Text>
          </Text>
        </View>

        {publicProfile ? (
          <View style={styles.statsCard}>
            <ProfileStatsRow
              cells={[
                {
                  label: 'P&L this week',
                  value: `${weeklyPositive ? '+' : ''}${formatDollars(publicProfile.stats.weeklyRealizedPnlCents, { compact: true })}`,
                  accent: weeklyPositive ? 'up' : 'down',
                },
                {
                  label: 'Stocks created',
                  value: publicProfile.stats.stocksCreated.toLocaleString('en-US'),
                },
                {
                  label: 'Trades made',
                  value: publicProfile.stats.tradesMade.toLocaleString('en-US'),
                },
              ]}
            />
          </View>
        ) : null}

        <View style={styles.monthlyCard}>
          <MonthlyStocksBar
            usage={
              publicProfile?.monthlyStocks ?? {
                used: 0,
                limit: 10,
                resetAt: new Date().toISOString(),
              }
            }
          />
        </View>

        {isGuest ? (
          <View style={styles.warning}>
            <TriangleAlert color={colors.goldAccent} size={18} />
            <Text style={styles.warningText}>
              You're a guest — your progress will be lost if you switch devices.
            </Text>
          </View>
        ) : null}

        {/* Big call-out cards for the two most-clicked profile
            destinations — Settings (chrome management) and Refer
            (revenue). Same visual weight as the claim CTA so they
            read as primary actions, not buried menu rows. */}
        <View style={styles.calloutGrid}>
          <Pressable
            onPress={() => router.push('/refer')}
            style={({ pressed }) => [
              styles.callout,
              styles.calloutRefer,
              pressed ? styles.calloutPressed : null,
            ]}
            accessibilityRole="button"
          >
            <UserPlus color={colors.background} size={22} strokeWidth={2.5} />
            <Text style={styles.calloutTitleDark}>Refer a friend</Text>
            <Text style={styles.calloutSubDark}>+$5,000 each</Text>
          </Pressable>
          <Pressable
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [
              styles.callout,
              styles.calloutSettings,
              pressed ? styles.calloutPressed : null,
            ]}
            accessibilityRole="button"
          >
            <SettingsIcon color={colors.primary} size={22} strokeWidth={2.5} />
            <Text style={styles.calloutTitle}>Settings</Text>
            <Text style={styles.calloutSub}>Notifications, privacy, sign out</Text>
          </Pressable>
        </View>

        {/* The "View public profile" quick-link stays on the
            profile because it's a one-tap action distinct from
            settings. Everything else (edit, notifications, sign
            out, delete) moved fully into /settings — duplicating
            the row list here was confusing. */}
        <Pressable
          onPress={() => router.push(`/u/${encodeURIComponent(user.username)}`)}
          style={({ pressed }) => [
            styles.viewPublicBtn,
            pressed ? styles.viewPublicBtnPressed : null,
          ]}
          accessibilityRole="button"
        >
          <Share2 color={colors.textPrimary} size={16} strokeWidth={2.25} />
          <Text style={styles.viewPublicText}>View public profile</Text>
        </Pressable>

        {user.isAdmin || user.isWatcher ? (
          <Pressable
            onPress={() => router.push('/admin')}
            style={({ pressed }) => [styles.adminBtn, pressed ? styles.adminBtnPressed : null]}
            accessibilityRole="button"
          >
            <ShieldAlert color={colors.primary} size={16} strokeWidth={2.25} />
            <Text style={styles.adminBtnText}>
              {user.isAdmin ? 'Admin tools' : 'Moderation queue'}
            </Text>
          </Pressable>
        ) : null}

        {isGuest ? (
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed ? styles.primaryBtnPressed : null,
              ]}
              onPress={() => router.push('/auth/sign-up')}
            >
              <Text style={styles.primaryBtnText}>Sign up to save your progress</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.secondaryBtn,
                pressed ? styles.secondaryBtnPressed : null,
              ]}
              onPress={() => router.push('/auth/sign-in')}
            >
              <Text style={styles.secondaryBtnText}>I already have an account</Text>
            </Pressable>
          </View>
        ) : null}

        <Text style={styles.legal}>
          Ref code <Text style={styles.referralMono}>{user.referralCode}</Text> · 13+ only · play
          money only
        </Text>
      </ScrollView>
      <VipPromptModal visible={vipPromptOpen} onClose={() => setVipPromptOpen(false)} />
    </View>
  );
}

function TopChrome({
  onBack,
  shareProfile,
}: {
  onBack: () => void;
  shareProfile?: { username: string; netWorthCents: string };
}) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle}>Profile</Text>
      <View style={styles.chromeBtn}>
        {shareProfile ? (
          <ShareButton
            message={{
              context: 'profile',
              data: {
                username: shareProfile.username,
                netWorthCents: shareProfile.netWorthCents,
                url: `${siteOrigin()}/u/${encodeURIComponent(shareProfile.username)}`,
              },
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },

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

  errorBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  errorTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  retryBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  retryText: { color: colors.textPrimary, fontWeight: '600' },

  claimCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.xs,
  },
  claimTitle: { color: colors.background, fontSize: 22, fontWeight: '800' },
  claimCopy: { color: colors.background, fontSize: 14, opacity: 0.85, lineHeight: 20 },

  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  heroHandle: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' },
  heroJoined: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary, marginTop: 2 },

  netWorthCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.xs,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  netWorthValue: { fontFamily: 'Menlo', fontSize: 40, fontWeight: '800', color: colors.primary },
  netWorthSub: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  netWorthSubMono: { color: colors.textPrimary },

  statsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  monthlyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },

  warning: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.goldAccent,
    backgroundColor: withAlpha(colors.goldAccent, 0.08),
  },
  warningText: { flex: 1, color: colors.textPrimary, fontSize: 13, lineHeight: 18 },

  calloutGrid: { flexDirection: 'row', gap: spacing.md },
  callout: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: 6,
    minHeight: 120,
  },
  calloutPressed: { opacity: 0.92 },
  calloutRefer: { backgroundColor: colors.primary, borderColor: colors.primary },
  calloutSettings: {
    backgroundColor: colors.surface,
    borderColor: withAlpha(colors.primary, 0.4),
  },
  calloutTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  calloutSub: { color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
  calloutTitleDark: {
    color: colors.background,
    fontSize: 17,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  calloutSubDark: { color: colors.background, fontSize: 12, opacity: 0.75 },

  viewPublicBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  viewPublicBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  viewPublicText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },

  adminBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: withAlpha(colors.primary, 0.1),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.5),
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  adminBtnPressed: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.16),
  },
  adminBtnText: { color: colors.primary, fontWeight: '700', fontSize: 14 },

  actions: { gap: spacing.md },
  primaryBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnPressed: { opacity: 0.9 },
  primaryBtnText: { color: colors.background, fontWeight: '800', fontSize: 16 },
  secondaryBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  secondaryBtnText: { color: colors.textPrimary, fontWeight: '600', fontSize: 15 },

  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.3,
  },
  referralMono: { fontFamily: 'Menlo', color: colors.textPrimary },
});
