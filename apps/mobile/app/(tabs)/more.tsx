import { useRouter } from 'expo-router';
import {
  ChevronRight,
  CircleHelp,
  type LucideIcon,
  Settings,
  ShoppingBag,
  Trophy,
  UserPlus,
  Users,
} from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Header } from '../../src/components/Header';
import { withAlpha } from '../../src/lib/colors';
import { colors, radius, spacing } from '../../src/lib/theme';

/**
 * More tab. Holds the long-tail destinations that don't earn a
 * dedicated bottom-nav slot: Leaderboards, Refer, Settings, Clans,
 * Shop. Replaces the previous Boards tab — the Trophy is now one
 * row inside this menu.
 *
 * Rows split into two sections so the affordance reads less like a
 * settings dump: Play (top — leaderboards, clans, shop) vs Account
 * (bottom — refer, settings, help). The Play group's icons + lime
 * badges echo the trading game's vocabulary; Account is the muted
 * utility area.
 */
export default function MoreTab() {
  const router = useRouter();
  return (
    <View style={styles.root}>
      <Header title="More" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>More</Text>

        <Section label="Play">
          <Row
            icon={Trophy}
            tint="gold"
            label="Leaderboards"
            sub="Top traders, creators, and stocks"
            onPress={() => router.push('/leaderboards')}
          />
          <Row
            icon={Users}
            label="Clans"
            sub="VIP clan chat + private stocks"
            soon
            onPress={() => {}}
          />
          <Row
            icon={ShoppingBag}
            label="Shop"
            sub="Currency packs + VIP membership"
            soon
            onPress={() => {}}
            isLast
          />
        </Section>

        <Section label="Account">
          <Row
            icon={UserPlus}
            tint="lime"
            label="Refer a friend"
            sub="You both get +$5,000 on their first trade"
            onPress={() => router.push('/refer')}
          />
          <Row
            icon={Settings}
            label="Settings"
            sub="Notifications, privacy, sign out"
            onPress={() => router.push('/settings')}
          />
          <Row
            icon={CircleHelp}
            label="Help & support"
            sub="support@stockwars.app"
            soon
            onPress={() => {}}
            isLast
          />
        </Section>

        <Text style={styles.legal}>13+ only · play money only</Text>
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
  sub,
  onPress,
  soon,
  isLast,
  tint,
}: {
  icon: LucideIcon;
  label: string;
  sub?: string;
  onPress: () => void;
  soon?: boolean;
  isLast?: boolean;
  tint?: 'lime' | 'gold';
}) {
  const iconColor =
    tint === 'lime' ? colors.primary : tint === 'gold' ? colors.goldAccent : colors.textPrimary;
  const iconBg =
    tint === 'lime'
      ? withAlpha(colors.primary, 0.12)
      : tint === 'gold'
        ? withAlpha(colors.goldAccent, 0.15)
        : colors.surfaceElev;
  return (
    <Pressable
      onPress={onPress}
      disabled={soon}
      style={({ pressed }) => [
        styles.row,
        isLast ? null : styles.rowDivider,
        pressed && !soon ? styles.rowPressed : null,
        soon ? styles.rowDisabled : null,
      ]}
      accessibilityRole="button"
    >
      <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
        <Icon color={iconColor} size={20} strokeWidth={2.25} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowLabel}>{label}</Text>
        {sub ? (
          <Text style={styles.rowSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowRight}>
        {soon ? <Text style={styles.rowSoon}>Soon</Text> : null}
        <ChevronRight color={colors.textSecondary} size={16} strokeWidth={2.25} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },

  h1: {
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: spacing.xs,
  },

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
    minHeight: 64,
  },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowPressed: { backgroundColor: colors.surfaceElev },
  rowDisabled: { opacity: 0.55 },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowLabel: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  rowSub: { color: colors.textSecondary, fontSize: 12 },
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
    letterSpacing: 0.5,
    marginTop: spacing.md,
  },
});
