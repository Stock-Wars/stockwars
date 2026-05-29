import type { MyReportRow, ReportReason, ReportStatus } from '@stockwars/api-client';
import { Stack } from 'expo-router';
import { ChevronLeft, MessageSquareWarning } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

const REASON_LABEL: Record<ReportReason, string> = {
  HATE_SPEECH: 'Hate speech',
  SEXUAL_CONTENT: 'Sexual content',
  TARGETED_HARASSMENT: 'Targeted harassment',
  REAL_PERSON_NONFAMOUS: 'Real person',
  SPAM: 'Spam',
  OTHER: 'Other',
};

const STATUS_LABEL: Record<ReportStatus, string> = {
  PENDING: 'Pending review',
  APPROVED: 'Action taken',
  REJECTED: 'Closed — no action',
  DUPLICATE: 'Closed — duplicate',
};

/**
 * Settings → My reports. Lists every moderation report the viewer
 * has filed, oldest at the bottom, with the queue state. Lets the
 * user follow up on what they flagged without needing admin access.
 */
export default function MyReportsScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const [reports, setReports] = useState<MyReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.listMyReports();
      setReports(res.reports);
    } catch (err) {
      console.warn('[stockwars] listMyReports failed', err);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }

  if (loading) return <OrbitLoaderScreen />;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>My reports</Text>
        <View style={styles.chromeBtn} />
      </View>

      <FlatList
        data={reports}
        keyExtractor={(r) => r.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing['2xl'] }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MessageSquareWarning color={colors.textSecondary} size={28} strokeWidth={2.25} />
            <Text style={styles.emptyText}>You haven't filed any reports.</Text>
            <Text style={styles.emptySub}>
              Use the Report button on a stock, comment, or profile to flag something for the
              moderators.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <View style={styles.rowHeader}>
              <Text style={styles.reason}>{REASON_LABEL[item.reason]}</Text>
              <View
                style={[
                  styles.statusPill,
                  item.status === 'PENDING' ? styles.statusPending : styles.statusDone,
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    item.status === 'PENDING' ? styles.statusTextPending : styles.statusTextDone,
                  ]}
                >
                  {STATUS_LABEL[item.status]}
                </Text>
              </View>
            </View>
            <Text style={styles.rowMeta}>
              {item.targetType.toLowerCase()} · filed {relativeTime(item.createdAt)}
              {item.reviewedAt ? ` · reviewed ${relativeTime(item.reviewedAt)}` : ''}
            </Text>
            {item.detail ? <Text style={styles.detail}>{item.detail}</Text> : null}
            {item.resolution ? (
              <Text style={styles.resolution}>Mod note: {item.resolution}</Text>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86_400)}d ago`;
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

  list: { padding: spacing.lg },
  divider: { height: spacing.sm },

  row: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reason: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowMeta: {
    color: colors.textSecondary,
    fontSize: 11,
    fontFamily: 'Menlo',
    textTransform: 'lowercase',
  },
  detail: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
  resolution: {
    color: colors.textSecondary,
    fontSize: 12,
    fontStyle: 'italic',
  },

  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  statusPending: {
    backgroundColor: withAlpha(colors.goldAccent, 0.15),
    borderColor: withAlpha(colors.goldAccent, 0.5),
  },
  statusDone: {
    backgroundColor: colors.surfaceElev,
    borderColor: colors.border,
  },
  statusText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  statusTextPending: { color: colors.goldAccent },
  statusTextDone: { color: colors.textSecondary },

  empty: {
    paddingTop: spacing['3xl'],
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyText: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginTop: spacing.md },
  emptySub: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
});
