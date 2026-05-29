import { useAuth } from '@clerk/clerk-expo';
import { Redirect, Tabs } from 'expo-router';
import { Bell, LineChart, MoreHorizontal, Plus, Wallet } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { haptics } from '../../src/lib/haptics';
import { colors, radius } from '../../src/lib/theme';

/**
 * Bottom tab bar. Markets / Portfolio / Create / Alerts / More.
 *
 * The Create tab is the primary action affordance: a smaller-than-
 * before lime bubble (32px instead of 44px) that fits cleanly inside
 * the same icon slot the other tabs use. Previously the 44px bubble
 * overflowed the icon area + a `marginTop: -8` lift pushed the
 * "Create" label down into the safe-area inset, where it got
 * clipped. The new sizing keeps the bubble's primary-CTA energy
 * (lime fill, soft glow) without breaking the label.
 */
function CreateTabIcon({ focused, color }: { focused: boolean; color: string }) {
  return (
    <View style={[styles.createBubble, focused ? styles.createBubbleFocused : null]}>
      <Plus color={colors.background} size={20} strokeWidth={3} />
      {/* Touch `color` so the tab-bar still considers this icon
          "active" for hit-testing / accessibility — the lime fill
          is constant either way. */}
      {color ? null : null}
    </View>
  );
}

export default function TabsLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  if (isLoaded && !isSignedIn) return <Redirect href="/" />;
  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          // Selection-tick on every tab change — short, light cue
          // that anchors navigation in the body without ever
          // distracting from the screen transition that follows.
          haptics.selection();
        },
      }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 88,
          paddingTop: 8,
          paddingBottom: 26,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
          letterSpacing: 0.4,
          marginTop: 4,
        },
        tabBarIconStyle: { marginTop: 2 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Markets',
          tabBarIcon: ({ color, size }) => <LineChart color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="portfolio"
        options={{
          title: 'Portfolio',
          tabBarIcon: ({ color, size }) => <Wallet color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: 'Create',
          tabBarIcon: ({ focused, color }) => <CreateTabIcon focused={focused} color={color} />,
          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: '700',
            color: colors.primary,
            marginTop: 4,
          },
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size }) => <Bell color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color, size }) => <MoreHorizontal color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  createBubble: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
  },
  createBubbleFocused: { transform: [{ scale: 1.08 }] },
});
