import { useAuth, useClerk, useSignUp } from '@clerk/clerk-expo';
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

type Stage = 'form' | 'verify';

/**
 * Sign-up screen. Mirrors apps/web's claim flow:
 *
 *   1. If a guest session is active, mark a pending guest-merge
 *      token (stored in SecureStore) and sign the guest out — Clerk
 *      refuses to run `signUp.create` while a session is live.
 *   2. Collect username/email/password, hand to `signUp.create`.
 *   3. Send an email verification code, then attempt it.
 *   4. On success, `setActive(createdSessionId)`. SessionProvider
 *      picks up the new session, consumes the pending guest-merge
 *      token, and the API transfers the guest's balance + holdings
 *      onto the new account.
 *
 * Falls back gracefully if the merge token mint fails (the user can
 * still finish signup, they just keep a $10k starting balance instead
 * of carrying their guest progress over).
 */
export default function SignUpScreen() {
  const router = useRouter();
  const api = useApi();
  const { isSignedIn } = useAuth();
  const { signOut, user: clerkUser } = useClerk();
  const { signUp, setActive, isLoaded } = useSignUp();

  const guestEmail = clerkUser?.primaryEmailAddress?.emailAddress;
  const isGuest = Boolean(guestEmail?.startsWith('guest_'));

  const [stage, setStage] = useState<Stage>('form');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Already claimed → no need for this screen.
    if (isSignedIn && !isGuest) router.replace('/(tabs)');
  }, [isSignedIn, isGuest, router]);

  async function prepareForSignUp(): Promise<boolean> {
    if (!isGuest) return true;
    setPreparing(true);
    try {
      const { token } = await api.markPendingGuestMerge();
      await setPendingGuestMergeToken(token);
    } catch (err) {
      console.warn('[stockwars] markPendingGuestMerge failed', err);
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

  async function handleStartSignUp() {
    if (!isLoaded || !signUp) return;
    setError(null);
    setBusy(true);
    try {
      const ok = await prepareForSignUp();
      if (!ok) {
        setBusy(false);
        return;
      }
      await signUp.create({
        username: username.trim(),
        emailAddress: email.trim(),
        password,
      });
      await signUp.prepareEmailAddressVerification({ strategy: 'email_code' });
      setStage('verify');
    } catch (err) {
      console.error('[stockwars] sign-up create failed', err);
      setError(clerkErrorMessage(err, 'Could not start sign-up.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify() {
    if (!isLoaded || !signUp || !setActive) return;
    setError(null);
    setBusy(true);
    try {
      const attempt = await signUp.attemptEmailAddressVerification({ code: code.trim() });
      if (attempt.status !== 'complete' || !attempt.createdSessionId) {
        throw new Error('Verification failed. Double-check the code and try again.');
      }
      await setActive({ session: attempt.createdSessionId });
      // SessionProvider sees the auth change, consumes the pending
      // guest-merge token, and reloads /me with the merged state.
      router.replace('/(tabs)');
    } catch (err) {
      console.error('[stockwars] sign-up verify failed', err);
      setError(clerkErrorMessage(err, 'Could not verify your email.'));
      setBusy(false);
    }
  }

  const submitting = busy || preparing;

  return (
    <Screen edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {stage === 'form' ? (
            <>
              <View style={styles.heading}>
                <Text style={styles.title}>Sign up to save your progress.</Text>
                <Text style={styles.subtitle}>
                  Lock in your balance and stocks so you don't lose them when you switch devices.
                </Text>
              </View>
              <View style={styles.form}>
                <TextField
                  label="Username"
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username-new"
                  textContentType="username"
                  editable={!submitting}
                />
                <TextField
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  editable={!submitting}
                />
                <TextField
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password-new"
                  textContentType="newPassword"
                  secureTextEntry
                  editable={!submitting}
                  error={error}
                />
                <Button
                  label="Create account"
                  onPress={handleStartSignUp}
                  loading={submitting}
                  disabled={!username || !email || !password}
                />
              </View>
              <View style={styles.footer}>
                <Text style={styles.footerText}>Already have one?</Text>
                <Pressable onPress={() => router.replace('/auth/sign-in')} hitSlop={8}>
                  <Text style={styles.footerLink}>Sign in</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.heading}>
                <Text style={styles.title}>Check your email.</Text>
                <Text style={styles.subtitle}>
                  We sent a 6-digit code to {email}. Enter it below to finish.
                </Text>
              </View>
              <View style={styles.form}>
                <TextField
                  label="Verification code"
                  value={code}
                  onChangeText={setCode}
                  autoCapitalize="none"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  textContentType="oneTimeCode"
                  editable={!submitting}
                  error={error}
                />
                <Button
                  label="Verify and continue"
                  onPress={handleVerify}
                  loading={submitting}
                  disabled={code.length < 4}
                />
                <Pressable onPress={() => setStage('form')} hitSlop={8} style={styles.backRow}>
                  <Text style={styles.footerLink}>Edit details</Text>
                </Pressable>
              </View>
            </>
          )}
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
  subtitle: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
  form: { gap: spacing.lg },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  footerText: { color: colors.textSecondary, fontSize: 14 },
  footerLink: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  backRow: { alignItems: 'center', marginTop: spacing.sm },
  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.5,
    marginTop: 'auto',
  },
});
