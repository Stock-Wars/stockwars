import { ClerkLoaded, ClerkLoading, ClerkProvider } from '@clerk/clerk-expo';
import { StripeProvider } from '@stripe/stripe-react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StockWarsLogo } from '../src/components/StockWarsLogo';
import { requireClerkPublishableKey, stripePublishableKey } from '../src/lib/env';
import { SessionProvider } from '../src/lib/session';
import { colors, spacing } from '../src/lib/theme';
import { tokenCache } from '../src/lib/token-cache';

/**
 * Brand-first loading surface — used as the fallback under
 * `<ClerkLoading>` (so the gap between the native iOS splash ending
 * and the Clerk SDK becoming ready is filled with the Stock Wars
 * wordmark instead of a blank white screen).
 */
function BrandSplash() {
  return (
    <View style={brandStyles.root}>
      <StockWarsLogo layout="splash" size="xl" />
      <Text style={brandStyles.legal}>13+ only · play money only</Text>
    </View>
  );
}

const brandStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.xl,
  },
  legal: {
    position: 'absolute',
    bottom: spacing['2xl'],
    color: colors.textSecondary,
    fontSize: 12,
    letterSpacing: 0.5,
  },
});

export default function RootLayout() {
  const publishableKey = requireClerkPublishableKey();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
        {/* Branded splash bridges the gap from native splash → Clerk
            ready. Without this, the screen flashes blank for several
            hundred ms on cold launch and post-signout. */}
        <ClerkLoading>
          <BrandSplash />
        </ClerkLoading>
        <ClerkLoaded>
          <StripeProvider publishableKey={stripePublishableKey} urlScheme="stockwars">
            <SafeAreaProvider>
              <SessionProvider>
                <StatusBar style="light" backgroundColor={colors.background} />
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.background },
                    animation: 'fade',
                  }}
                />
              </SessionProvider>
            </SafeAreaProvider>
          </StripeProvider>
        </ClerkLoaded>
      </ClerkProvider>
    </GestureHandlerRootView>
  );
}
