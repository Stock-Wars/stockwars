import type { NotificationPrefs } from '@stockwars/api-client';
import { Bell, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';

type PerTypeKey = Exclude<keyof NotificationPrefs, 'notificationsEnabled'>;

// Shared Switch color tuple so master + per-type rows always render
// with the SAME track color. Inlining this twice with subtly
// different shapes was making one row's switch read as a
// different green than the others.
const SWITCH_TRACK = { false: colors.surfaceElev, true: withAlpha(colors.primary, 0.6) };

const PER_TYPE_ROWS: Array<{ key: PerTypeKey; label: string; sub: string }> = [
  {
    key: 'notifyCommentsOnHeldStock',
    label: 'Comments on your stocks',
    sub: 'When someone posts on a stock you hold shares in.',
  },
  {
    key: 'notifyRepliesToYourComment',
    label: 'Replies to your comments',
    sub: 'When someone replies to a comment you wrote.',
  },
  {
    key: 'notifyReactionsOnYourComment',
    label: 'Reactions on your comments',
    sub: "Pump, send, rekt — debounced so a viral comment doesn't spam.",
  },
  {
    key: 'notifyBuysOfYourStock',
    label: 'Buys of your stock',
    sub: 'When someone buys a stock you created.',
  },
  {
    key: 'notifySellsOfYourStock',
    label: 'Sells of your stock',
    sub: 'When someone sells a stock you created.',
  },
  {
    key: 'notifyLeaderboardAppearances',
    label: 'Leaderboard appearances',
    sub: 'When you or one of your stocks lands in the top 10 of any leaderboard. Once per board per week.',
  },
  {
    key: 'notifyLikesOnYourStock',
    label: 'Likes on your stocks',
    sub: "When someone likes a stock you created. Debounced so a viral stock doesn't spam.",
  },
  {
    key: 'notifyReferralPayouts',
    label: 'Referral payouts',
    sub: "When a referred friend's first trade lands and you get +$5,000.",
  },
];

/**
 * Settings → Notifications section. Master switch + expandable
 * per-type rows. Mirrors apps/web/src/components/settings-shell.tsx
 * notification UI: each row toggles a single `NotificationPrefs`
 * boolean via PATCH /api/me/notification-prefs.
 *
 * Toggling is optimistic — the local state flips immediately and
 * the PATCH lands in the background. If the request fails we roll
 * back the bit and surface a one-line warning.
 */
export function NotificationsSection() {
  const api = useApi();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const next = await api.getNotificationPrefs();
      setPrefs(next);
    } catch (err) {
      console.warn('[stockwars] notification prefs load failed', err);
      setError('Could not load preferences.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function patch(key: keyof NotificationPrefs, value: boolean) {
    if (!prefs) return;
    const previous = prefs[key];
    setPrefs({ ...prefs, [key]: value });
    setError(null);
    try {
      const next = await api.patchNotificationPrefs({ [key]: value });
      setPrefs(next);
    } catch (err) {
      console.warn('[stockwars] notification prefs patch failed', err);
      setPrefs((cur) => (cur ? { ...cur, [key]: previous } : cur));
      setError("Couldn't save — tap to retry.");
    } finally {
    }
  }

  const master = prefs?.notificationsEnabled ?? true;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>In-app notifications</Text>
        <Text style={styles.sectionSubtitle}>
          Bell notifications inside Stock Wars. Flip the master switch to mute everything.
        </Text>
      </View>

      <View style={styles.body}>
        <View style={styles.row}>
          <View style={styles.iconWrap}>
            <Bell color={colors.textPrimary} size={16} strokeWidth={2.25} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.label}>Notifications</Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </View>
          {/* The switch IS the affordance — no loader needed on
              toggles. If the save fails, the bit rolls back and
              the error line above explains why. */}
          {/* No disabled gate on the master — looks immediately
              interactive, and patch() returns early if prefs are
              still loading. Track/thumb colors come from a shared
              tuple so the master + per-type switches render
              identically — was previously inlined twice with
              slightly different `disabled` math, which made one
              row's thumb look "off" relative to the others. */}
          <Switch
            value={master}
            onValueChange={(v) => void patch('notificationsEnabled', v)}
            trackColor={SWITCH_TRACK}
            thumbColor={master ? colors.primary : colors.textSecondary}
            ios_backgroundColor={colors.surfaceElev}
          />
        </View>

        <Pressable
          onPress={() => setExpanded((v) => !v)}
          style={({ pressed }) => [styles.expander, pressed ? styles.expanderPressed : null]}
          accessibilityRole="button"
        >
          <Text style={styles.expanderLabel}>Customize per-type</Text>
          {expanded ? (
            <ChevronUp color={colors.primary} size={14} strokeWidth={2.5} />
          ) : (
            <ChevronDown color={colors.primary} size={14} strokeWidth={2.5} />
          )}
        </Pressable>

        {expanded
          ? PER_TYPE_ROWS.map((row, idx) => {
              const value = prefs ? Boolean(prefs[row.key]) : false;
              const disabled = !master;
              return (
                <View
                  key={row.key}
                  style={[
                    styles.detailRow,
                    idx === PER_TYPE_ROWS.length - 1 ? null : styles.detailRowDivider,
                    disabled ? styles.detailRowDisabled : null,
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0, paddingRight: spacing.md }}>
                    <Text style={styles.detailLabel}>{row.label}</Text>
                    <Text style={styles.detailSub}>{row.sub}</Text>
                  </View>
                  <Switch
                    value={value}
                    disabled={disabled}
                    onValueChange={(v) => void patch(row.key, v)}
                    trackColor={SWITCH_TRACK}
                    thumbColor={value ? colors.primary : colors.textSecondary}
                    ios_backgroundColor={colors.surfaceElev}
                  />
                </View>
              );
            })
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  sectionHeader: { gap: 4 },
  sectionTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  sectionSubtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  body: {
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
    minHeight: 60,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 12, marginTop: 2 },

  expander: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  expanderPressed: { backgroundColor: colors.surfaceElev },
  expanderLabel: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.primary,
    fontWeight: '700',
  },

  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 64,
  },
  detailRowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  detailRowDisabled: { opacity: 0.45 },
  detailLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  detailSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 16 },
});
