import { useUser } from '@clerk/clerk-expo';
import { Stack, useRouter } from 'expo-router';
import { ChevronLeft, LogIn, UserPlus } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../../src/components/Avatar';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { haptics } from '../../src/lib/haptics';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

/**
 * Settings → Switch account. Standalone page (not an Alert sheet)
 * with two big primary actions:
 *
 *   - Sign in to an existing account  → push `/auth/sign-in?intent=switch`
 *   - Add a new account               → push `/auth/sign-up?intent=switch`
 *
 * Crucially we do NOT sign the current user out before navigating.
 * Sign-out happens atomically on the form submit inside sign-in /
 * sign-up. That means tapping the back arrow on this page (or on
 * the next sign-in page) returns the user to Settings WITH their
 * original session still active — no "Sign in to view your
 * profile" error from popping into stale unauthed history.
 */
export default function SwitchAccountScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const session = useSession();
  const { user: clerkUser } = useUser();
  // `api` reserved for a future multi-session list — Clerk's manual
  // multi-session mode would let us list every signed-in account
  // and tap to switch without re-entering credentials. Out of scope
  // for this pass; the single-session swap pattern below is the
  // shipping behavior.
  void useApi;

  const currentUser = session.state.kind === 'ready' ? session.state.user : null;
  const currentEmail = clerkUser?.primaryEmailAddress?.emailAddress ?? null;

  function goSignIn() {
    haptics.tap();
    router.push('/auth/sign-in?intent=switch');
  }

  function goSignUp() {
    haptics.tap();
    router.push('/auth/sign-up?intent=switch');
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Switch account</Text>
        <View style={styles.chromeBtn} />
      </View>

      <View style={styles.body}>
        {currentUser ? (
          <View style={styles.currentCard}>
            <Text style={styles.currentLabel}>Currently signed in as</Text>
            <View style={styles.currentRow}>
              <Avatar
                username={currentUser.username}
                imageUrl={currentUser.profileImageUrl}
                size={48}
                bare
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.currentName} numberOfLines={1}>
                  @{currentUser.username}
                </Text>
                {currentEmail ? (
                  <Text style={styles.currentEmail} numberOfLines={1}>
                    {currentEmail}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Pressable
            onPress={goSignIn}
            style={({ pressed }) => [styles.actionCard, pressed ? styles.actionCardPressed : null]}
            accessibilityRole="button"
            accessibilityLabel="Sign in to existing account"
          >
            <View style={styles.actionIcon}>
              <LogIn color={colors.primary} size={20} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.actionTitle}>Sign in to an existing account</Text>
              <Text style={styles.actionSub}>
                Already have another Stock Wars account? Sign in with that account's username +
                password.
              </Text>
            </View>
          </Pressable>

          <Pressable
            onPress={goSignUp}
            style={({ pressed }) => [styles.actionCard, pressed ? styles.actionCardPressed : null]}
            accessibilityRole="button"
            accessibilityLabel="Add a new account"
          >
            <View style={styles.actionIcon}>
              <UserPlus color={colors.primary} size={20} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.actionTitle}>Add a new account</Text>
              <Text style={styles.actionSub}>
                Create a brand-new Stock Wars account. Your current session keeps its progress —
                this one starts fresh.
              </Text>
            </View>
          </Pressable>
        </View>

        <Text style={styles.legal}>
          Your current session stays active until you submit the next sign-in. Tap back any time to
          return to Settings without changing anything.
        </Text>
      </View>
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

  body: { flex: 1, padding: spacing.lg, gap: spacing.lg },

  currentCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  currentLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  currentRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  currentName: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  currentEmail: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
    fontFamily: 'Menlo',
  },

  actions: { gap: spacing.md },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  actionCardPressed: {
    borderColor: withAlpha(colors.primary, 0.5),
    backgroundColor: colors.surfaceElev,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: withAlpha(colors.primary, 0.12),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.35),
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  actionSub: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 },

  legal: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
    marginTop: 'auto',
  },
});
