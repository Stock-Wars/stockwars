import { useClerk } from '@clerk/clerk-expo';
import { formatDollars } from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { Button } from '../../src/components/Button';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';

/**
 * Profile screen, now accessed by tapping the avatar in the shared
 * Header (Phase 2 restructure pulled Profile out of the tab bar).
 * Same content the Phase 1 profile tab carried — claim-account CTA
 * for guests, identity block, stats grid, action list — with the
 * stats grid expanded to mirror web's "total trades / stocks created
 * / current streak" affordances.
 *
 * Stats marked "—" are placeholders pending API extension. /me only
 * carries the stock-creation usage; trade count + listings-achieved
 * surface from a later phase's /portfolio extension.
 */
export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, reload } = useSession();
  const { signOut } = useClerk();
  const [signingOut, setSigningOut] = useState(false);

  if (state.kind === 'loading') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={() => router.back()} />
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </View>
    );
  }

  if (state.kind === 'error' || state.kind === 'unauthed') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={() => router.back()} />
        <View style={styles.center}>
          <Text style={styles.errorText}>
            {state.kind === 'error' ? state.message : 'Sign in to view your profile.'}
          </Text>
          <Button label="Retry" onPress={reload} variant="secondary" />
        </View>
      </View>
    );
  }

  const { user } = state;
  const isGuest = user.accountClaimedAt === null;
  const memberSince = new Date(user.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      router.replace('/');
    } catch (err) {
      console.error('[stockwars] sign out failed', err);
      setSigningOut(false);
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {isGuest ? (
          <Pressable
            style={({ pressed }) => [styles.claimCard, pressed ? { opacity: 0.94 } : null]}
            onPress={() => router.push('/auth/sign-up')}
            accessibilityRole="button"
          >
            <Text style={styles.claimTitle}>Claim your account</Text>
            <Text style={styles.claimCopy}>
              Lock in your balance, stocks, and streak so you don't lose them when you switch
              devices.
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.identity}>
          <Avatar username={user.username} imageUrl={user.profileImageUrl} size={72} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.username} numberOfLines={1}>
              @{user.username}
            </Text>
            {user.email ? (
              <Text style={styles.email} numberOfLines={1}>
                {user.email}
              </Text>
            ) : null}
            <Text style={styles.referral} numberOfLines={1}>
              Ref code: <Text style={styles.referralMono}>{user.referralCode}</Text>
            </Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <Stat label="Cash" value={formatDollars(user.cashBalance)} mono accent />
          <Stat label="Streak" value={`${user.streakDays}d`} />
          <Stat label="Joined" value={memberSince} />
          <Stat label="Referrals" value={`${user.referralCount}`} />
        </View>

        {isGuest ? (
          <View style={styles.warning}>
            <TriangleAlert color={colors.goldAccent} size={18} />
            <Text style={styles.warningText}>
              You're a guest — your progress will be lost if you switch devices.
            </Text>
          </View>
        ) : null}

        <Section>
          <Row label="Edit profile" stub onPress={() => router.push('/profile/edit')} />
          <Row label="Refer a friend" stub onPress={() => {}} />
          <Row label="Notifications" stub onPress={() => {}} />
          <Row label="Settings" stub onPress={() => {}} />
        </Section>

        {isGuest ? (
          <View style={styles.actions}>
            <Button label="Claim your account" onPress={() => router.push('/auth/sign-up')} />
            <Button
              label="I already have an account"
              variant="secondary"
              onPress={() => router.push('/auth/sign-in')}
            />
          </View>
        ) : (
          <Button
            label="Sign out"
            variant="danger"
            loading={signingOut}
            onPress={handleSignOut}
            style={{ marginTop: spacing.md }}
          />
        )}
      </ScrollView>
    </View>
  );
}

function Section({ children }: { children: React.ReactNode }) {
  return <View style={styles.section}>{children}</View>;
}

function Row({ label, stub, onPress }: { label: string; stub?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowRight}>
        {stub ? <Text style={styles.rowStub}>Soon</Text> : null}
        <ChevronRight color={colors.textSecondary} size={16} strokeWidth={2.25} />
      </View>
    </Pressable>
  );
}

function TopChrome({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle}>Profile</Text>
      <View style={styles.chromeBtn} />
    </View>
  );
}

function Stat({
  label,
  value,
  mono,
  accent,
}: { label: string; value: string; mono?: boolean; accent?: boolean }) {
  return (
    <View style={styles.statCell}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text
        style={[
          styles.statValue,
          mono ? styles.statValueMono : null,
          accent ? styles.statValueAccent : null,
        ]}
      >
        {value}
      </Text>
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

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  errorText: { color: colors.textSecondary },

  claimCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.xs,
  },
  claimTitle: { color: colors.background, fontSize: 22, fontWeight: '800' },
  claimCopy: { color: colors.background, fontSize: 14, opacity: 0.85, lineHeight: 20 },

  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  username: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  email: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  referral: { color: colors.textSecondary, fontSize: 12, marginTop: 4 },
  referralMono: { fontFamily: 'Menlo', color: colors.textPrimary },

  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  statCell: { flexBasis: '50%', paddingVertical: spacing.sm, gap: 4 },
  statLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  statValue: { color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  statValueMono: { fontFamily: 'Menlo' },
  statValueAccent: { color: colors.primary },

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

  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowPressed: { backgroundColor: colors.surfaceElev },
  rowLabel: { color: colors.textPrimary, fontSize: 15 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowStub: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.textSecondary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },

  actions: { gap: spacing.md },
});
