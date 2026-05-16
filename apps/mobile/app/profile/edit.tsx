import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../src/components/Screen';
import { colors, spacing } from '../../src/lib/theme';

export default function ProfileEditStub() {
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerTitle: 'Edit profile',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.textPrimary,
          headerShadowVisible: false,
        }}
      />
      <Screen>
        <View style={styles.body}>
          <Text style={styles.title}>Coming soon.</Text>
          <Text style={styles.copy}>
            Change your username, avatar, and notification preferences. We're cooking it up — back
            in a later drop.
          </Text>
        </View>
      </Screen>
    </>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, justifyContent: 'center', gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '600' },
  copy: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
