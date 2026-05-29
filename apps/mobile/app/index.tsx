import { useAuth, useSignIn } from '@clerk/clerk-expo';
import { Redirect } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { StockWarsLogo } from '../src/components/StockWarsLogo';
import { makeAnonApi } from '../src/lib/api';
import { colors, spacing } from '../src/lib/theme';

// First-launch splash. Three paths out:
//   - Clerk session already exists → forward to (tabs).
//   - No session: POST /api/auth/create-guest, exchange the returned
//     ticket via Clerk's `signIn.create({ strategy: 'ticket' })`, set
//     it active, then forward to (tabs).
//   - Provisioning fails → render an error with retry. We don't fall
//     through silently because every authed screen relies on a Clerk
//     session being present, including the guest one.
export default function SplashScreen() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const { signIn, setActive, isLoaded: signInLoaded } = useSignIn();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // React strict-mode double-mount + Clerk re-renders both fire the
  // effect twice. The guard prevents two simultaneous create-guest
  // calls, which would burn a wasted guest row in Postgres.
  const startedRef = useRef(false);

  useEffect(() => {
    if (!authLoaded || !signInLoaded) return;
    if (isSignedIn) return;
    if (startedRef.current) return;
    if (!signIn || !setActive) return;
    startedRef.current = true;
    setBusy(true);
    void (async () => {
      try {
        const anon = makeAnonApi();
        const { ticket } = await anon.createGuest({});
        const attempt = await signIn.create({ strategy: 'ticket', ticket });
        if (attempt.status !== 'complete' || !attempt.createdSessionId) {
          throw new Error(`Unexpected sign-in status: ${attempt.status}`);
        }
        await setActive({ session: attempt.createdSessionId });
        // setActive triggers a Clerk state change; the next render
        // of this component sees `isSignedIn === true` and falls
        // through to the <Redirect /> below.
      } catch (err) {
        console.error('[stockwars] guest provisioning failed', err);
        setError("Couldn't start a guest session. Pull to retry.");
        startedRef.current = false;
        setBusy(false);
      }
    })();
  }, [authLoaded, signInLoaded, isSignedIn, signIn, setActive]);

  // Deferred loader: returning users with a warm Clerk session
  // redirect before the 200ms window elapses, so they never see a
  // spinner flash. Only true first-launch provisioning crosses it.

  if (authLoaded && isSignedIn) {
    return <Redirect href="/(tabs)" />;
  }

  // Cold-load brand splash — same `<StockWarsLogo layout="splash" />`
  // on both the loading and the error paths. Paints synchronously
  // on the very first frame so the app feels instant; nothing else
  // (no fonts, no images, no animations) blocks initial render.
  return (
    <View style={styles.root}>
      <StockWarsLogo layout="splash" size="xl" />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Text style={styles.legal}>13+ only · play money only</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.xl,
  },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  legal: {
    position: 'absolute',
    bottom: spacing['2xl'],
    color: colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.5,
  },
});
