import { useClerk } from '@clerk/clerk-expo';
import { Stack, useRouter } from 'expo-router';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  LogOut,
  type LucideIcon,
  Shield,
  Trash2,
  UserPen,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';

/**
 * Settings screen. Phase 2.1 stub — most rows are flagged "Soon"
 * pending the corresponding web→mobile ports (notification prefs,
 * VIP customization, force-rename). The two rows that DO work this
 * phase are Sign out and Delete account, both of which hit the
 * existing Clerk + `/api/me/delete` flows directly.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state } = useSession();
  const { signOut } = useClerk();
  const api = useApi();
  const [busy, setBusy] = useState(false);

  const isClaimed = state.kind === 'ready' ? state.user.accountClaimedAt !== null : false;

  async function handleSignOut() {
    Alert.alert(
      'Sign out?',
      'You can sign back in any time. A new guest session will start until you do.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await signOut();
              router.replace('/');
            } catch (err) {
              console.error('[stockwars] sign out failed', err);
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  async function handleDelete() {
    Alert.alert(
      'Delete account?',
      "This wipes your balance, holdings, and trades. You can't undo it.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await api.deleteAccount();
              await signOut();
              router.replace('/');
            } catch (err) {
              console.error('[stockwars] delete account failed', err);
              Alert.alert('Could not delete', 'Try again in a moment.');
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.chromeBtn}>
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Settings</Text>
        <View style={styles.chromeBtn} />
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Section label="Account">
          <Row
            icon={UserPen}
            label="Edit profile"
            soon
            onPress={() => router.push('/profile/edit')}
          />
          <Row icon={Bell} label="Notification preferences" soon onPress={() => {}} />
          <Row icon={Shield} label="Privacy & data" soon onPress={() => {}} isLast />
        </Section>

        <Section label="Session">
          <Row
            icon={LogOut}
            label="Sign out"
            disabled={busy}
            onPress={handleSignOut}
            isLast={!isClaimed}
          />
          {isClaimed ? (
            <Row
              icon={Trash2}
              label="Delete account"
              danger
              disabled={busy}
              onPress={handleDelete}
              isLast
            />
          ) : null}
        </Section>

        <Text style={styles.legal}>
          Stock Wars uses play money. 13+ only.
          {'\n'}Need help? support@stockwars.app
        </Text>
      </ScrollView>
    </View>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={styles.sectionLabel}>{label}</Text>
      <View style={styles.section}>{children}</View>
    </View>
  );
}

function Row({
  icon: Icon,
  label,
  onPress,
  soon,
  danger,
  disabled,
  isLast,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  soon?: boolean;
  danger?: boolean;
  disabled?: boolean;
  isLast?: boolean;
}) {
  const tint = danger ? colors.danger : colors.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || soon}
      style={({ pressed }) => [
        styles.row,
        isLast ? null : styles.rowDivider,
        pressed && !disabled && !soon ? styles.rowPressed : null,
        disabled ? styles.rowDisabled : null,
      ]}
    >
      <View style={styles.rowIcon}>
        <Icon color={tint} size={18} strokeWidth={2.25} />
      </View>
      <Text style={[styles.rowLabel, { color: tint }]}>{label}</Text>
      <View style={styles.rowRight}>
        {soon ? <Text style={styles.rowSoon}>Soon</Text> : null}
        {!soon && !danger ? (
          <ChevronRight color={colors.textSecondary} size={16} strokeWidth={2.25} />
        ) : null}
      </View>
    </Pressable>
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
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  scroll: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] },

  sectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginLeft: spacing.xs,
  },
  section: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 52,
  },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowPressed: { backgroundColor: colors.surfaceElev },
  rowDisabled: { opacity: 0.5 },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '600' },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowSoon: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },

  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.md,
  },
});
