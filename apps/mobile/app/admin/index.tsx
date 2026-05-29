import {
  type AdminResolveReportBody,
  ApiError,
  type ReportListItem,
  type ReportReason,
  type ReportTargetSnapshot,
} from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import {
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Crown,
  type LucideIcon,
  MessageSquareWarning,
  ScrollText,
  ShieldAlert,
  TrendingUp,
  Users,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { StockWarsDots } from '../../src/components/StockWarsDots';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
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

/**
 * Mobile admin landing. Surfaces the PENDING report queue — the
 * most time-sensitive admin workload — with Approve / Reject
 * buttons that call `/api/admin/reports/:id/resolve`. Anything
 * beyond resolution (force-delete a stock, issue a strike, edit
 * promo schedules, etc.) lives on the web admin; the bottom card
 * deep-links there.
 *
 * Read-only for watchers — the API will 403 watcher resolves and
 * we surface that as an inline alert.
 */
export default function AdminScreen() {
  const insets = useSafeAreaInsets();
  const api = useApi();
  const onBack = useSafeBack();
  const { state } = useSession();

  const [reports, setReports] = useState<ReportListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.adminListReports({ status: 'PENDING', limit: 25 });
      setReports(res.reports);
    } catch (err) {
      console.warn('[stockwars] adminListReports failed', err);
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

  const [resolveTarget, setResolveTarget] = useState<ReportListItem | null>(null);

  async function reject(report: ReportListItem) {
    if (resolvingId) return;
    setResolvingId(report.id);
    try {
      await api.adminResolveReport(report.id, { status: 'REJECTED' });
      setReports((prev) => prev.filter((r) => r.id !== report.id));
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        Alert.alert('Read-only', "Watchers can browse the queue but can't resolve.");
      } else {
        Alert.alert('Could not reject', 'Try again, or use the web admin.');
      }
    } finally {
      setResolvingId(null);
    }
  }

  async function resolveWithAction(
    report: ReportListItem,
    body: AdminResolveReportBody,
  ): Promise<boolean> {
    if (resolvingId) return false;
    setResolvingId(report.id);
    try {
      await api.adminResolveReport(report.id, body);
      setReports((prev) => prev.filter((r) => r.id !== report.id));
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        Alert.alert('Read-only', "Watchers can browse the queue but can't resolve.");
      } else {
        Alert.alert('Could not resolve', 'Try again, or use the web admin.');
      }
      return false;
    } finally {
      setResolvingId(null);
    }
  }

  if (loading) return <OrbitLoaderScreen />;

  const role = state.kind === 'ready' ? (state.user.isAdmin ? 'Admin' : 'Watcher') : null;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Admin</Text>
        <View style={styles.chromeBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View style={styles.hero}>
          <ShieldAlert color={colors.primary} size={22} strokeWidth={2.25} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.h1}>Admin</Text>
            <Text style={styles.heroSub}>
              {role ?? 'Restricted'} · {reports.length} pending reports
            </Text>
          </View>
        </View>

        <NavGrid />

        <Text style={styles.sectionHeader}>Reports queue</Text>

        {reports.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Queue clear. Nice.</Text>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {reports.map((r) => (
              <ReportCard
                key={r.id}
                report={r}
                busy={resolvingId === r.id}
                onResolve={() => setResolveTarget(r)}
                onReject={() => void reject(r)}
              />
            ))}
          </View>
        )}
      </ScrollView>

      <ResolveSheet
        report={resolveTarget}
        onClose={() => setResolveTarget(null)}
        onResolved={async (body) => {
          if (!resolveTarget) return false;
          const ok = await resolveWithAction(resolveTarget, body);
          if (ok) setResolveTarget(null);
          return ok;
        }}
      />
    </View>
  );
}

const NAV_SECTIONS: ReadonlyArray<{
  path: string;
  label: string;
  copy: string;
  icon: LucideIcon;
}> = [
  {
    path: '/admin/economy',
    label: 'Economy',
    copy: 'Money supply, daily volume, top transactions.',
    icon: BarChart3,
  },
  {
    path: '/admin/stocks',
    label: 'Stocks',
    copy: 'Force-rename or force-delete a stock.',
    icon: TrendingUp,
  },
  {
    path: '/admin/users',
    label: 'Users',
    copy: 'Adjust balance, issue strikes, change role.',
    icon: Users,
  },
  {
    path: '/admin/promotion',
    label: 'Promotion',
    copy: 'Assign WATCHER / ADMIN / NONE roles in bulk.',
    icon: Crown,
  },
  {
    path: '/admin/modlog',
    label: 'Mod log',
    copy: 'Every admin action with attribution.',
    icon: ScrollText,
  },
  {
    path: '/admin/comments',
    label: 'Comments',
    copy: 'Recent comments + soft-deletes.',
    icon: MessageSquareWarning,
  },
];

function NavGrid() {
  const router = useRouter();
  // Per-route explicit handlers — the previous map-with-string-cast
  // produced empty hrefs at runtime in some Expo Router builds. Hard-
  // coding each push() resolves to the file-routed page reliably.
  function go(path: string) {
    router.navigate(path as Parameters<typeof router.navigate>[0]);
  }
  return (
    <View style={styles.navGrid}>
      {NAV_SECTIONS.map((s) => {
        const Icon = s.icon;
        return (
          <Pressable
            key={s.path}
            onPress={() => go(s.path)}
            style={({ pressed }) => [styles.navCard, pressed ? styles.navCardPressed : null]}
            accessibilityRole="button"
          >
            <View style={styles.navIcon}>
              <Icon color={colors.primary} size={18} strokeWidth={2.25} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.navTitle}>{s.label}</Text>
              <Text style={styles.navCopy} numberOfLines={2}>
                {s.copy}
              </Text>
            </View>
            <ChevronRight color={colors.textSecondary} size={16} strokeWidth={2.25} />
          </Pressable>
        );
      })}
    </View>
  );
}

function ReportCard({
  report,
  busy,
  onResolve,
  onReject,
}: {
  report: ReportListItem;
  busy: boolean;
  onResolve: () => void;
  onReject: () => void;
}) {
  const router = useRouter();
  const target = describeTarget(report.target);
  const tappable = targetHref(report);

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.reasonBadge}>{REASON_LABEL[report.reason]}</Text>
        <Text style={styles.cardTime}>{relativeTime(report.createdAt)}</Text>
      </View>
      <Pressable disabled={!tappable} onPress={() => tappable && router.push(tappable)}>
        <Text style={styles.targetTitle}>{target.title}</Text>
        {target.subtitle ? <Text style={styles.targetSub}>{target.subtitle}</Text> : null}
      </Pressable>
      {report.detail ? <Text style={styles.detail}>{report.detail}</Text> : null}
      {report.reporter ? (
        <Text style={styles.reporter}>Reported by @{report.reporter.username}</Text>
      ) : null}
      <View style={styles.actions}>
        <Pressable
          onPress={onReject}
          disabled={busy}
          style={({ pressed }) => [
            styles.actionBtn,
            styles.actionReject,
            pressed && !busy ? styles.actionPressed : null,
            busy ? styles.actionDisabled : null,
          ]}
        >
          <X color={colors.textPrimary} size={16} strokeWidth={2.25} />
          <Text style={styles.actionText}>Reject</Text>
        </Pressable>
        <Pressable
          onPress={onResolve}
          disabled={busy}
          style={({ pressed }) => [
            styles.actionBtn,
            styles.actionApprove,
            pressed && !busy ? styles.actionPressed : null,
            busy ? styles.actionDisabled : null,
          ]}
        >
          {busy ? (
            <StockWarsDots size="sm" tone="onLime" />
          ) : (
            <>
              <Check color={colors.background} size={16} strokeWidth={2.5} />
              <Text style={styles.actionTextDark}>Resolve</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Resolve sheet: lets the admin attach an optional resolution
 * note + pick a follow-up action — no action, issue strike, or
 * ban (24h / 7d / forever). Mirrors the web admin's resolve flow
 * so moderators see the same options on both platforms.
 */
function ResolveSheet({
  report,
  onClose,
  onResolved,
}: {
  report: ReportListItem | null;
  onClose: () => void;
  onResolved: (body: AdminResolveReportBody) => Promise<boolean>;
}) {
  const insets = useSafeAreaInsets();
  const [note, setNote] = useState('');
  const [action, setAction] = useState<
    { kind: 'none' } | { kind: 'issue_strike' } | { kind: 'issue_ban'; days: number | null }
  >({ kind: 'none' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!report) {
      setNote('');
      setAction({ kind: 'none' });
    }
  }, [report]);

  if (!report) return null;

  // Strike + ban actions need to target a USER. Reports on a stock
  // target the creator; comment reports target the comment author;
  // user reports target the user directly.
  const targetUserId = (() => {
    if (report.target.kind === 'stock') return report.target.creatorId;
    if (report.target.kind === 'comment') return report.target.userId;
    if (report.target.kind === 'user') {
      // The list response has the username but not the id directly on
      // the user-target snapshot; fall back to the reporter or just
      // disallow strike/ban for user-targets in the sheet.
      return null;
    }
    return null;
  })();

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      let serverAction: AdminResolveReportBody['action'];
      if (action.kind === 'none') {
        serverAction = { kind: 'none' };
      } else if (action.kind === 'issue_strike') {
        if (!targetUserId) {
          Alert.alert('No target user', 'Strike requires a comment- or stock-report target.');
          return;
        }
        serverAction = {
          kind: 'issue_strike',
          targetUserId,
          reason: note.trim() || 'Resolved from report',
        };
      } else {
        if (!targetUserId) {
          Alert.alert('No target user', 'Ban requires a comment- or stock-report target.');
          return;
        }
        serverAction = {
          kind: 'issue_ban',
          targetUserId,
          reason: note.trim() || 'Resolved from report',
          days: action.days,
        };
      }
      await onResolved({
        status: 'APPROVED',
        resolution: note.trim() || null,
        action: serverAction,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <Pressable style={resolveStyles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[resolveStyles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
        >
          <View style={resolveStyles.dragHandle} />
          <Text style={resolveStyles.title}>Resolve report</Text>
          <Text style={resolveStyles.sub}>{REASON_LABEL[report.reason]}</Text>

          <Text style={resolveStyles.fieldLabel}>Resolution note (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Anything future-you should know about this decision"
            placeholderTextColor={colors.textSecondary}
            style={resolveStyles.input}
            multiline
          />

          <Text style={resolveStyles.fieldLabel}>Follow-up action</Text>
          <View style={{ gap: spacing.xs }}>
            <ActionChoice
              label="No follow-up"
              sub="Close as legit — no strike, no ban"
              active={action.kind === 'none'}
              onPress={() => setAction({ kind: 'none' })}
            />
            <ActionChoice
              label="Issue strike"
              sub="Adds a strike to the target user's record"
              active={action.kind === 'issue_strike'}
              disabled={!targetUserId}
              onPress={() => setAction({ kind: 'issue_strike' })}
            />
            <ActionChoice
              label="Ban 24h"
              sub="Temporary ban — auto-lifts after one day"
              active={action.kind === 'issue_ban' && action.days === 1}
              disabled={!targetUserId}
              onPress={() => setAction({ kind: 'issue_ban', days: 1 })}
            />
            <ActionChoice
              label="Ban 7 days"
              sub="Week-long ban"
              active={action.kind === 'issue_ban' && action.days === 7}
              disabled={!targetUserId}
              onPress={() => setAction({ kind: 'issue_ban', days: 7 })}
            />
            <ActionChoice
              label="Ban forever"
              sub="Permanent — only undone via web admin"
              active={action.kind === 'issue_ban' && action.days === null}
              disabled={!targetUserId}
              onPress={() => setAction({ kind: 'issue_ban', days: null })}
            />
          </View>

          <View style={resolveStyles.submitRow}>
            <Pressable onPress={onClose} style={resolveStyles.secondaryBtn}>
              <Text style={resolveStyles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() => void submit()}
              disabled={busy}
              style={[resolveStyles.primaryBtn, busy ? resolveStyles.btnDisabled : null]}
            >
              {busy ? (
                <StockWarsDots size="md" tone="onLime" />
              ) : (
                <Text style={resolveStyles.primaryBtnText}>Resolve</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ActionChoice({
  label,
  sub,
  active,
  disabled,
  onPress,
}: {
  label: string;
  sub: string;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        resolveStyles.choice,
        active ? resolveStyles.choiceActive : null,
        disabled ? resolveStyles.choiceDisabled : null,
        pressed && !disabled ? resolveStyles.choicePressed : null,
      ]}
    >
      <Text style={[resolveStyles.choiceLabel, active ? resolveStyles.choiceLabelActive : null]}>
        {label}
      </Text>
      <Text style={resolveStyles.choiceSub}>{sub}</Text>
    </Pressable>
  );
}

function describeTarget(t: ReportTargetSnapshot): { title: string; subtitle: string | null } {
  switch (t.kind) {
    case 'stock':
      return {
        title: `$${t.ticker} — ${t.displayName}`,
        subtitle: `Stock by @${t.creatorUsername ?? '—'}`,
      };
    case 'comment':
      return {
        title: `"${t.body.slice(0, 80)}${t.body.length > 80 ? '…' : ''}"`,
        subtitle: `Comment by @${t.username} on $${t.stockTicker}`,
      };
    case 'user':
      return { title: `@${t.username}`, subtitle: t.isBanned ? 'Already banned' : 'User profile' };
    case 'missing':
      return { title: 'Target deleted', subtitle: null };
  }
}

function targetHref(report: ReportListItem): string | null {
  const t = report.target;
  switch (t.kind) {
    case 'stock':
      // Stock reports route to the mobile-built admin stock detail
      // (not the public stock page) so moderators see admin-only
      // metrics like reports-against and force-delete state.
      return `/admin/stocks/${encodeURIComponent(report.targetId)}`;
    case 'comment':
      return `/s/${encodeURIComponent(t.stockTicker)}`;
    case 'user':
      return `/u/${encodeURIComponent(t.username)}`;
    default:
      return null;
  }
}

function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diff = (Date.now() - t) / 1000;
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86_400)}d`;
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

  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },

  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  h1: { color: colors.textPrimary, fontSize: 26, fontWeight: '800' },
  heroSub: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },

  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
  },
  emptyText: { color: colors.textSecondary, fontSize: 14 },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reasonBadge: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.danger,
    fontWeight: '700',
  },
  cardTime: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
  targetTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  targetSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  detail: {
    color: colors.textPrimary,
    fontSize: 13,
    lineHeight: 18,
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  reporter: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },

  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  actionReject: { backgroundColor: colors.surfaceElev, borderColor: colors.border },
  actionApprove: { backgroundColor: colors.primary, borderColor: colors.primary },
  actionPressed: { opacity: 0.88 },
  actionDisabled: { opacity: 0.6 },
  actionText: { color: colors.textPrimary, fontWeight: '700' },
  actionTextDark: { color: colors.background, fontWeight: '800' },

  sectionHeader: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
    marginTop: spacing.sm,
  },

  navGrid: { gap: spacing.sm },
  navCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  navCardPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  navIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.1),
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  navCopy: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 16 },
});

const resolveStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  dragHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  sub: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  fieldLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  input: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.textPrimary,
    fontSize: 14,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  choice: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 2,
  },
  choiceActive: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.1),
  },
  choicePressed: { opacity: 0.88 },
  choiceDisabled: { opacity: 0.5 },
  choiceLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  choiceLabelActive: { color: colors.primary },
  choiceSub: { color: colors.textSecondary, fontSize: 12 },
  submitRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  secondaryBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: { color: colors.textPrimary, fontWeight: '700' },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  primaryBtnText: { color: colors.background, fontWeight: '800' },
  btnDisabled: { opacity: 0.6 },
});
