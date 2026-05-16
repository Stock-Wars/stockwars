import { useAuth } from '@clerk/clerk-expo';
import { Redirect, Tabs } from 'expo-router';
import { Bell, LineChart, Plus, Trophy, Wallet } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '../../src/lib/theme';

/**
 * Bottom tab bar. Phase 2 restructure: Markets / Portfolio / Create /
 * Boards / Alerts — mirrors the mobile bottom nav on the web app.
 * Profile moved out of the tabs and lives behind the avatar tap in
 * the shared Header (one screen above this layer in the stack).
 *
 * The Create tab gets the lime-fill primary-CTA treatment: filled
 * lime circle around the plus icon, slightly raised so it pops out
 * of the row.
 */
function CreateTabIcon({ focused }: { focused: boolean }) {
  return (
    <View style={[styles.createBubble, focused ? styles.createBubbleFocused : null]}>
      <Plus color={colors.background} size={24} strokeWidth={2.75} />
    </View>
  );
}

export default function TabsLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  if (isLoaded && !isSignedIn) return <Redirect href="/" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 84,
          paddingTop: 8,
          paddingBottom: 24,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', letterSpacing: 0.4 },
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
          tabBarIcon: ({ focused }) => <CreateTabIcon focused={focused} />,
          tabBarLabelStyle: { fontSize: 10, fontWeight: '700', color: colors.primary },
        }}
      />
      <Tabs.Screen
        name="boards"
        options={{
          title: 'Boards',
          tabBarIcon: ({ color, size }) => <Trophy color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: 'Alerts',
          tabBarIcon: ({ color, size }) => <Bell color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  createBubble: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -8,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  createBubbleFocused: { transform: [{ scale: 1.05 }] },
});
