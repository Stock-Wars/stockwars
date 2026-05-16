import { useAuth, useClerk, useSignIn } from '@clerk/clerk-expo';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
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

  // Detect a guest session by the synthetic email Clerk seeds — same
  // pattern apps/web uses in guest-aware-clerk-shell.tsx. A claimed
  // user already has an authenticated session; we shouldn't be on
  // this screen for them, but if we are, bounce home.
  const guestEmail = clerkUser?.primaryEmailAddress?.emailAddress;
  const isGuest = Boolean(guestEmail?.startsWith('guest_'));

  useEffect(() => {
    if (isSignedIn && !isGuest) {
      router.replace('/(tabs)');
    }
  }, [isSignedIn, isGuest, router]);

  async function prepareForSignIn(): Promise<boolean> {
    if (!isGuest) return true;
    setPreparing(true);
    try {
      // Mint the merge token while the guest session is still active —
      // the server only allows this for unclaimed users. Stash in
      // SecureStore so it survives the Clerk sign-out + reload + new
      // sign-in dance.
      const { token } = await api.markPendingGuestMerge();
      await setPendingGuestMergeToken(token);
    } catch (err) {
      console.warn('[stockwars] markPendingGuestMerge failed', err);
      // Non-fatal — user can still sign in, they just lose any guest
      // balance. Surface to telemetry rather than blocking.
    }
    try {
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
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.heading}>
            <Text style={styles.title}>Welcome back.</Text>
            <Text style={styles.subtitle}>Sign in to pick up where you left off.</Text>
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
  scroll: { flexGrow: 1, gap: spacing['2xl'] },
  heading: { gap: spacing.xs, marginTop: spacing.lg },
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
