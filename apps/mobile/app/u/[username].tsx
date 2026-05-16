import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../../src/lib/theme';

/**
 * Public profile stub. Phase 2 routes from leaderboard rows + top
 * holders here. The full profile UI (badges, holdings, trade history,
 * referral panel) is a later-phase port — for now this just shows a
 * friendly placeholder so taps don't dead-end.
 */
export default function PublicProfileStub() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.chromeBtn}>
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.handle}>@{username}</Text>
        <View style={styles.chromeBtn} />
      </View>
      <View style={styles.body}>
        <Text style={styles.title}>Profile coming soon.</Text>
        <Text style={styles.copy}>
          Holdings, badges, and trade history land in a later drop. For now, you can keep tabs on
          them in the leaderboards.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  handle: { color: colors.textPrimary, fontWeight: '700', fontSize: 16, fontFamily: 'Menlo' },
  body: {
    flex: 1,
    padding: spacing.xl,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.md,
  },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '700' },
  copy: { color: colors.textSecondary, textAlign: 'center', fontSize: 14, lineHeight: 20 },
});
