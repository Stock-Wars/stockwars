import { useClerk } from '@clerk/clerk-expo';
import { formatDollars } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { TriangleAlert } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';

export default function ProfileTab() {
  const { state, reload } = useSession();
  const { signOut } = useClerk();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  if (state.kind === 'loading') {
    return (
      <Screen>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Screen>
    );
  }

  if (state.kind === 'error' || state.kind === 'unauthed') {
    return (
      <Screen>
        <View style={styles.center}>
          <Text style={styles.errorText}>
            {state.kind === 'error' ? state.message : 'Sign in to view your profile.'}
          </Text>
          <Button label="Retry" onPress={reload} variant="secondary" />
        </View>
      </Screen>
    );
  }

  const { user } = state;
  const isGuest = user.accountClaimedAt === null;
  const initial = (user.username?.[0] ?? '?').toUpperCase();
  const memberSince = new Date(user.createdAt).toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      // After sign-out, /index re-provisions a fresh guest. Replace
      // rather than push so the back gesture can't return to a
      // signed-out profile.
      router.replace('/');
    } catch (err) {
      console.error('[stockwars] sign out failed', err);
      setSigningOut(false);
    }
  }

  return (
    <Screen>
      {isGuest ? (
        <Pressable style={styles.claimCard} onPress={() => router.push('/auth/sign-up')}>
          <Text style={styles.claimTitle}>Claim your account</Text>
          <Text style={styles.claimCopy}>
            Lock in your balance, stocks, and streak so you don't lose them when you switch devices.
          </Text>
        </Pressable>
      ) : null}

      <View style={styles.identity}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <Pressable onPress={() => router.push('/profile/edit')}>
          <Text style={styles.username}>@{user.username}</Text>
          {user.email ? <Text style={styles.email}>{user.email}</Text> : null}
        </Pressable>
      </View>

      <View style={styles.statRow}>
        <Stat label="Cash" value={formatDollars(user.cashBalance)} mono accent />
        <Stat label="Streak" value={`${user.streakDays}d`} />
        <Stat label="Joined" value={memberSince} />
      </View>

      {isGuest ? (
        <View style={styles.warning}>
          <TriangleAlert color={colors.goldAccent} size={18} />
          <Text style={styles.warningText}>
            You're a guest — your progress will be lost if you switch devices.
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        {isGuest ? (
          <>
            <Button label="Claim your account" onPress={() => router.push('/auth/sign-up')} />
            <Button
              label="I already have an account"
              variant="secondary"
              onPress={() => router.push('/auth/sign-in')}
            />
          </>
        ) : (
          <Button label="Sign out" variant="danger" loading={signingOut} onPress={handleSignOut} />
        )}
      </View>
    </Screen>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg },
  errorText: { color: colors.textSecondary, fontSize: 15, textAlign: 'center' },

  claimCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    gap: spacing.xs,
  },
  claimTitle: { color: colors.background, fontSize: 22, fontWeight: '800' },
  claimCopy: { color: colors.background, fontSize: 14, opacity: 0.8, lineHeight: 20 },

  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    marginBottom: spacing.xl,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '800',
  },
  username: { color: colors.textPrimary, fontSize: 22, fontWeight: '700' },
  email: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },

  statRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.xl,
  },
  statCell: { flex: 1, gap: spacing.xs },
  statLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  statValue: { color: colors.textPrimary, fontSize: 18, fontWeight: '600' },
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
    backgroundColor: 'rgba(251, 191, 36, 0.08)',
    marginBottom: spacing.xl,
  },
  warningText: { flex: 1, color: colors.textPrimary, fontSize: 13, lineHeight: 18 },

  actions: { marginTop: 'auto', gap: spacing.md },
});
