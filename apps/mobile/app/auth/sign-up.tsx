import { useAuth, useClerk, useSignUp } from '@clerk/clerk-expo';
import { useRouter } from 'expo-router';
import { Check, ChevronLeft } from 'lucide-react-native';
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
import { haptics } from '../../src/lib/haptics';
import { setPendingGuestMergeToken } from '../../src/lib/pending-guest-merge';
import { colors, radius, spacing } from '../../src/lib/theme';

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
  // Per Stock Wars compliance copy ("13+ only · play money only"),
  // the account itself can't be created without an explicit age
  // attestation. Stored as local state only — the legal weight is
  // the user actively ticking the checkbox before the submit
  // button unlocks; no PII is collected.
  const [ageConfirmed, setAgeConfirmed] = useState(false);

  // Back returns to the previous screen, falling back to the
  // splash only when there's no history. See the matching comment
  // in sign-in.tsx — sign-out happens on form submit, not on
  // navigation, so the previous screen still has a valid session.
  const onBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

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
    <Screen edges={['top', 'bottom']} padding={null}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {stage === 'form' ? (
            <>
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
                  <Text style={styles.title}>Sign up to save your progress.</Text>
                  <Text style={styles.subtitle}>
                    Lock in your balance and stocks so you don't lose them when you switch devices.
                  </Text>
                </View>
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
                <Pressable
                  onPress={() => {
                    haptics.selection();
                    setAgeConfirmed((v) => !v);
                  }}
                  style={styles.ageRow}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: ageConfirmed }}
                  accessibilityLabel="Confirm you are at least 13 years old"
                >
                  <View style={[styles.ageBox, ageConfirmed ? styles.ageBoxActive : null]}>
                    {ageConfirmed ? (
                      <Check color={colors.background} size={14} strokeWidth={3} />
                    ) : null}
                  </View>
                  <Text style={styles.ageText}>
                    I'm 13 or older and understand Stock Wars is a play-money game (no real cash or
                    securities).
                  </Text>
                </Pressable>
                <Button
                  label="Create account"
                  onPress={handleStartSignUp}
                  loading={submitting}
                  disabled={!username || !email || !password || !ageConfirmed}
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
                  <Text style={styles.title}>Check your email.</Text>
                  <Text style={styles.subtitle}>
                    We sent a 6-digit code to {email}. Enter it below to finish.
                  </Text>
                </View>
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
    marginTop: 2,
  },
  scroll: {
    flexGrow: 1,
    gap: spacing['2xl'],
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  ageRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  ageBox: {
    width: 22,
    height: 22,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  ageBoxActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  ageText: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
  },
  heading: { flex: 1, minWidth: 0, gap: spacing.xs },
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
