import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '../lib/session';
import { colors, spacing } from '../lib/theme';
import { Avatar } from './Avatar';
import { BalancePill } from './BalancePill';
import { Logo } from './Logo';

type Props = {
  title: string;
};

/**
 * Shared sticky header used on every tab. Logo on the left, tab title
 * inline, balance pill + avatar on the right. Tapping the avatar
 * pushes the /profile modal screen — keeps profile out of the tab bar
 * (Phase 2 spec) while staying one tap away.
 *
 * Applies its own safe-area-top inset so screens beneath it can
 * render edge-to-edge without each one re-implementing the inset
 * math.
 */
export function Header({ title }: Props) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state } = useSession();
  const username = state.kind === 'ready' ? state.user.username : null;
  const imageUrl = state.kind === 'ready' ? state.user.profileImageUrl : null;
  return (
    <View style={[styles.root, { paddingTop: insets.top + 6 }]}>
      <View style={styles.left}>
        <Logo size={28} />
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
      </View>
      <View style={styles.right}>
        <BalancePill />
        <Pressable
          onPress={() => router.push('/profile')}
          hitSlop={8}
          accessibilityLabel="Open profile"
          accessibilityRole="button"
        >
          <Avatar username={username} imageUrl={imageUrl} size={34} bare />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.background,
    borderBottomColor: colors.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexShrink: 1,
    minWidth: 0,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
});
