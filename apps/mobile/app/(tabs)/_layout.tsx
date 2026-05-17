import { useAuth } from '@clerk/clerk-expo';
import { Redirect, Tabs } from 'expo-router';
import { Bell, LineChart, MoreHorizontal, Plus, Wallet } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '../../src/lib/theme';

/**
 * Bottom tab bar. Markets / Portfolio / Create / More / Alerts —
 * Leaderboards moved off its own bottom slot into the More menu so
 * that slot covers Leaderboards + Clans + Shop + Refer + Settings
 * + Help. Profile still lives behind the header avatar tap.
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
          // Taller tab bar so the lime Create bubble (which floats
          // up via marginTop: -8) doesn't shove its own "Create"
          // label into the screen-bottom safe area.
          height: 92,
          paddingTop: 10,
          paddingBottom: 28,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600', letterSpacing: 0.4, marginTop: 2 },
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
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
    // Float the lime bubble slightly above the tab bar baseline,
    // but not so high that the "Create" label is clipped by the
    // safe-area inset. -2 sits the bubble just above the row line.
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -2,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  createBubbleFocused: { transform: [{ scale: 1.05 }] },
});
