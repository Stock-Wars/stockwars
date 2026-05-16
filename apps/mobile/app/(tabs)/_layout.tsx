import { useAuth } from '@clerk/clerk-expo';
import { Redirect, Tabs } from 'expo-router';
import { Compass, Home, Plus, User } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '../../src/lib/theme';

// The center "Create" tab is the primary CTA on the bottom nav — same
// pattern as the web app's lime-filled Create button. Renders a
// filled lime tile around the icon so it pops out of the row.
function CreateTabIcon({ focused }: { focused: boolean }) {
  return (
    <View style={[styles.createBubble, focused ? styles.createBubbleFocused : null]}>
      <Plus color={colors.background} size={24} strokeWidth={2.5} />
    </View>
  );
}

export default function TabsLayout() {
  const { isLoaded, isSignedIn } = useAuth();
  // Tabs require a Clerk session — either guest or claimed. If a user
  // somehow lands here unauthed (e.g. sign-out happened on another
  // tab) bounce back to the splash which will re-provision a guest.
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
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', letterSpacing: 0.4 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="discover"
        options={{
          title: 'Discover',
          tabBarIcon: ({ color, size }) => <Compass color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="create"
        options={{
          title: 'Create',
          tabBarIcon: ({ focused }) => <CreateTabIcon focused={focused} />,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '700', color: colors.primary },
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <User color={color} size={size} />,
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
  createBubbleFocused: {
    transform: [{ scale: 1.05 }],
  },
});
