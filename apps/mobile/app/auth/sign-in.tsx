import { useAuth, useClerk, useSignIn } from '@clerk/clerk-expo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Button } from '../../src/components/Button';
import { Screen } from '../../src/components/Screen';
import { TextField } from '../../src/components/TextField';
import { useApi } from '../../src/lib/api';
import { clerkErrorMessage } from '../../src/lib/clerk-error';
import { setPendingGuestMergeToken } from '../../src/lib/pending-guest-merge';
import { colors, spacing } from '../../src/lib/theme';

/**
 * Sign-in screen. Wired directly to Clerk's `useSignIn` hook —
 * @clerk/clerk-expo does not ship full hosted-UI components, so the
 * form fields are the native shell; the actual credential check,
 * session minting, and error reporting all happen inside Clerk.
 *
 * Pre-flight: if a guest session is active, mint a pending-merge
 * token and sign that session out before Clerk will let `signIn.create`
 * proceed. The new claimed session consumes the token on its first
 * authed boot (see SessionProvider) so the guest's balance and
 * holdings transfer onto the existing account.
 */
export default function SignInScreen() {
  const router = useRouter();
  const api = useApi();
  const { isSignedIn } = useAuth();
  const { signOut, user: clerkUser } = useClerk();
  const { signIn, setActive, isLoaded } = useSignIn();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);

  // Back returns to the previous screen — for the switch-account
  // path that's the switch-account page (Settings still has a
  // valid session because we no longer sign out before navigating
  // here; the sign-out happens atomically on form submit). When
  // there's no history (deep-link or cold start), fall back to the
  // splash, which guest-provisions a session.
  const onBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  // `intent=switch` opts out of the "already-signed-in claimed user
  // → bounce home" auto-redirect, so a viewer who deliberately
  // tapped Settings → Switch account stays on this screen and can
  // actually swap credentials. Without the flag a claimed user
  // landing here would be teleported to (tabs) before they could
  // type anything.
  const { intent } = useLocalSearchParams<{ intent?: string }>();
  const isSwitching = intent === 'switch';

  // Detect a guest session by the synthetic email Clerk seeds — same
  // pattern apps/web uses in guest-aware-clerk-shell.tsx.
  const guestEmail = clerkUser?.primaryEmailAddress?.emailAddress;
  const isGuest = Boolean(guestEmail?.startsWith('guest_'));

  useEffect(() => {
    if (isSignedIn && !isGuest && !isSwitching) {
      router.replace('/(tabs)');
    }
  }, [isSignedIn, isGuest, isSwitching, router]);

  async function prepareForSignIn(): Promise<boolean> {
    if (!isSignedIn) return true;
    setPreparing(true);
    if (isGuest) {
      try {
        // Mint the merge token while the guest session is still
        // active — the server only allows this for unclaimed users.
        // SecureStore survives the Clerk sign-out + new sign-in.
        const { token } = await api.markPendingGuestMerge();
        await setPendingGuestMergeToken(token);
      } catch (err) {
        console.warn('[stockwars] markPendingGuestMerge failed', err);
        // Non-fatal — user can still sign in, they just lose any guest
        // balance. Surface to telemetry rather than blocking.
      }
    }
    try {
      // Always sign out the current session before creating a new
      // one. Clerk's single-session mode rejects `signIn.create` while
      // any session is live; the switch-account flow lands here with
      // a claimed session still active, so this is what swaps them.
      await signOut();
    } catch (err) {
      setError(clerkErrorMessage(err));
      setPreparing(false);
      return false;
    }
    setPreparing(false);
    return true;
  }

  async function handleSubmit() {
    if (!isLoaded || !signIn || !setActive) return;
    setError(null);
    setBusy(true);
    try {
      const ok = await prepareForSignIn();
      if (!ok) {
        setBusy(false);
        return;
      }
      const attempt = await signIn.create({ identifier: identifier.trim(), password });
      if (attempt.status !== 'complete' || !attempt.createdSessionId) {
        throw new Error('Additional verification required. Try again from the web app.');
      }
      await setActive({ session: attempt.createdSessionId });
      router.replace('/(tabs)');
    } catch (err) {
      console.error('[stockwars] sign-in failed', err);
      setError(clerkErrorMessage(err, 'Could not sign in.'));
      setBusy(false);
    }
  }

  // Hide the form while we're still cleaning up a guest session — the
  // user would otherwise see a flash of the form before the sign-out
  // completes.
  const formDisabled = preparing || busy || !isLoaded;

  return (
    <Screen edges={['top', 'bottom']} padding={null}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Back chip sits to the LEFT of the heading copy in a row,
              not stacked above it. Matches the iOS pattern where
              "Back + screen title" share a single horizontal axis at
              the top of the page. */}
          <View style={styles.headerRow}>
            <Pressable
              onPress={onBack}
              hitSlop={10}
              style={styles.chromeBtn}
              accessibilityLabel="Back"
            >
              <ChevronLeft color={colors.textPrimary} size={22} strokeWidth={2.5} />
            </Pressable>
            <View style={styles.heading}>
              <Text style={styles.title}>Welcome back.</Text>
              <Text style={styles.subtitle}>Sign in to pick up where you left off.</Text>
            </View>
          </View>

          <View style={styles.form}>
            <TextField
              label="Username or email"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              autoComplete="username"
              autoCorrect={false}
              textContentType="username"
              keyboardType="email-address"
              editable={!formDisabled}
              returnKeyType="next"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoComplete="current-password"
              autoCorrect={false}
              textContentType="password"
              secureTextEntry
              editable={!formDisabled}
              returnKeyType="go"
              onSubmitEditing={handleSubmit}
              error={error}
            />
            <Button
              label="Sign in"
              onPress={handleSubmit}
              loading={busy || preparing}
              disabled={!identifier || !password}
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>New here?</Text>
            <Pressable onPress={() => router.replace('/auth/sign-up')} hitSlop={8}>
              <Text style={styles.footerLink}>Sign up</Text>
            </Pressable>
          </View>
          <Text style={styles.legal}>13+ only · play money only</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Inline row that holds the back chip + heading column. `flex: 1`
  // on the heading column lets the title wrap to multiple lines
  // without pushing the chip off-screen on narrow devices.
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  chromeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    // Tiny lift so the chip optical-aligns with the cap-height of
    // the heading rather than the baseline.
    marginTop: 2,
  },
  // Scroll content carries its own horizontal + bottom padding now
  // that the parent Screen no longer adds any — keeps the form
  // gutters identical to the previous layout.
  scroll: {
    flexGrow: 1,
    gap: spacing['2xl'],
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  heading: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { color: colors.textPrimary, fontSize: 32, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 15 },
  form: { gap: spacing.lg },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  footerText: { color: colors.textSecondary, fontSize: 14 },
  footerLink: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.5,
    marginTop: 'auto',
  },
});
