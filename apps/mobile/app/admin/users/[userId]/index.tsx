import {
  type AdminRole,
  type AdminUserDetailResponse,
  ApiError,
  formatDollars,
} from '@stockwars/api-client';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Ban,
  ChevronLeft,
  Crown,
  DollarSign,
  Eye,
  Hammer,
  type LucideIcon,
  User as UserIcon,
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
import Svg, { Path } from 'react-native-svg';
import { type AmountChoice, AmountSelector } from '../../../../src/components/AmountSelector';
import { OrbitLoaderScreen } from '../../../../src/components/OrbitLoader';
import { StockWarsDots } from '../../../../src/components/StockWarsDots';
import { useApi } from '../../../../src/lib/api';
import { withAlpha } from '../../../../src/lib/colors';
import { colors, radius, spacing } from '../../../../src/lib/theme';
import { useSafeBack } from '../../../../src/lib/use-safe-back';

/**
 * Admin → user detail. Mirrors the web admin's `/admin/users/[id]`
 * page: identity, balance history, recent trades, recent comments,
 * recent likes, reports lodged against them — plus the same
 * mutating actions (adjust balance, issue strike, set role) inline.
 *
 * Watchers see everything but get 403 on the mutating endpoints;
 * we surface that as a polite alert and the field stays unchanged.
 */
export default function AdminUserDetailScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();
  const { userId } = useLocalSearchParams<{ userId: string }>();

  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [mode, setMode] = useState<'idle' | 'adjust' | 'strike' | 'role' | 'ban'>('idle');
  // Per-section row caps. Default to 4 so each section stays scannable
  // on first load; admins can pull more via the inline AmountSelector
  // chip row without paging to a different screen.
  const [balanceLimit, setBalanceLimit] = useState<AmountChoice>(4);
  const [tradesLimit, setTradesLimit] = useState<AmountChoice>(4);
  const [commentsLimit, setCommentsLimit] = useState<AmountChoice>(4);
  const [likesLimit, setLikesLimit] = useState<AmountChoice>(4);
  const [reportsLimit, setReportsLimit] = useState<AmountChoice>(4);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await api.adminGetUserDetail(userId);
      setDetail(res);
    } catch (err) {
      console.warn('[stockwars] adminGetUserDetail failed', err);
    } finally {
      setLoading(false);
    }
  }, [api, userId]);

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
  if (!detail) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Chrome title="User" onBack={onBack} />
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Could not load user.</Text>
        </View>
      </View>
    );
  }

  const u = detail.user;
  const banned = u.isBanned || (u.activeBanUntil && new Date(u.activeBanUntil) > new Date());

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Chrome title={`@${u.username}`} onBack={onBack} />
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing['2xl'] }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <View style={styles.heroCard}>
          <View style={styles.heroHeader}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Pressable onPress={() => router.push(`/u/${encodeURIComponent(u.username)}`)}>
                <Text style={styles.heroName} numberOfLines={1}>
                  @{u.username}
                </Text>
              </Pressable>
              <Text style={styles.heroEmail} numberOfLines={1}>
                {u.email ?? 'no email'}
              </Text>
            </View>
            <View style={styles.badges}>
              {u.isAdmin ? <Badge label="admin" tone="primary" /> : null}
              {u.systemAccount ? <Badge label="system" tone="primary" /> : null}
              {banned ? <Badge label="banned" tone="danger" /> : null}
              {u.isDeleted ? <Badge label="deleted" tone="danger" /> : null}
            </View>
          </View>

          <View style={styles.statsRow}>
            <Stat label="Balance" value={formatDollars(u.cashBalanceCents, { compact: true })} />
            <Stat label="Strikes" value={u.strikes.toLocaleString('en-US')} />
            <Stat label="Streak" value={`${u.streakDays}d`} />
            <Stat label="Referrals" value={u.referralCount.toLocaleString('en-US')} />
          </View>

          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Joined</Text>
            <Text style={styles.metaValue}>{new Date(u.createdAt).toLocaleDateString()}</Text>
            <Text style={styles.metaDot}>·</Text>
            <Text style={styles.metaLabel}>Last seen</Text>
            <Text style={styles.metaValue}>
              {u.lastSessionAt ? relativeTime(u.lastSessionAt) : 'never'}
            </Text>
          </View>

          {u.commentBannedUntil ? (
            <Text style={styles.warning}>
              Comment-banned until {new Date(u.commentBannedUntil).toLocaleString()}
            </Text>
          ) : null}
          {u.activeBanUntil ? (
            <Text style={styles.warning}>
              Banned until {new Date(u.activeBanUntil).toLocaleString()}
            </Text>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <ActionBtn icon={DollarSign} label="Adjust" onPress={() => setMode('adjust')} />
          <ActionBtn icon={Ban} label="Strike" onPress={() => setMode('strike')} />
          <ActionBtn icon={Ban} label="Ban" onPress={() => setMode('ban')} />
          <ActionBtn
            icon={u.isAdmin ? Crown : UserIcon}
            label="Role"
            onPress={() => setMode('role')}
          />
        </View>

        <Section
          title={`Balance history · ${detail.balanceHistory.length}`}
          trailing={
            detail.balanceHistory.length > 0 ? (
              <AmountSelector
                value={balanceLimit}
                onChange={setBalanceLimit}
                options={LIMIT_OPTIONS}
                total={detail.balanceHistory.length}
              />
            ) : null
          }
        >
          {detail.balanceHistory.length === 0 ? (
            <EmptyRow text="No transactions." />
          ) : (
            <>
              <BalanceSparkline rows={detail.balanceHistory} />
              {applyLimit(detail.balanceHistory, balanceLimit).map((row) => {
                const amount = BigInt(row.amountCents);
                const positive = amount >= 0n;
                return (
                  <View key={row.id} style={styles.dataRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.dataPrimary} numberOfLines={1}>
                        {row.reason}
                      </Text>
                      <Text style={styles.dataSub}>{relativeTime(row.createdAt)}</Text>
                    </View>
                    <Text style={[styles.dataAmount, positive ? styles.pnlUp : styles.pnlDown]}>
                      {positive ? '+' : ''}
                      {formatDollars(row.amountCents, { compact: true })}
                    </Text>
                  </View>
                );
              })}
            </>
          )}
        </Section>

        <Section
          title={`Recent trades · ${detail.trades.length}`}
          trailing={
            detail.trades.length > 0 ? (
              <AmountSelector
                value={tradesLimit}
                onChange={setTradesLimit}
                options={LIMIT_OPTIONS}
                total={detail.trades.length}
              />
            ) : null
          }
        >
          {detail.trades.length === 0 ? (
            <EmptyRow text="No trades." />
          ) : (
            applyLimit(detail.trades, tradesLimit).map((t) => (
              <Pressable
                key={t.id}
                onPress={() => router.push(`/s/${encodeURIComponent(t.stock.ticker)}`)}
                style={styles.dataRow}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.dataPrimary} numberOfLines={1}>
                    {t.type} ${tickerOf(t.stock)} · {t.shares} sh
                  </Text>
                  <Text style={styles.dataSub}>
                    {relativeTime(t.createdAt)} · fee {formatDollars(t.feeCents, { compact: true })}
                  </Text>
                </View>
                <Text style={[styles.dataAmount, t.type === 'BUY' ? styles.pnlDown : styles.pnlUp]}>
                  {t.type === 'BUY' ? '-' : '+'}
                  {formatDollars(t.totalCents, { compact: true })}
                </Text>
              </Pressable>
            ))
          )}
        </Section>

        <Section
          title={`Recent comments · ${detail.comments.length}`}
          trailing={
            detail.comments.length > 0 ? (
              <AmountSelector
                value={commentsLimit}
                onChange={setCommentsLimit}
                options={LIMIT_OPTIONS}
                total={detail.comments.length}
              />
            ) : null
          }
        >
          {detail.comments.length === 0 ? (
            <EmptyRow text="No comments." />
          ) : (
            applyLimit(detail.comments, commentsLimit).map((c) => (
              <Pressable
                key={c.id}
                onPress={() => router.push(`/s/${encodeURIComponent(c.stock.ticker)}`)}
                style={styles.dataRow}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[styles.dataPrimary, c.deletedAt ? styles.strike : null]}
                    numberOfLines={2}
                  >
                    {c.body}
                  </Text>
                  <Text style={styles.dataSub}>
                    ${c.stock.ticker} · {relativeTime(c.createdAt)}
                    {c.deletedAt ? ' · deleted' : ''}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </Section>

        <Section
          title={`Likes · ${detail.likes.length}`}
          trailing={
            detail.likes.length > 0 ? (
              <AmountSelector
                value={likesLimit}
                onChange={setLikesLimit}
                options={LIMIT_OPTIONS}
                total={detail.likes.length}
              />
            ) : null
          }
        >
          {detail.likes.length === 0 ? (
            <EmptyRow text="No likes." />
          ) : (
            applyLimit(detail.likes, likesLimit).map((l) => (
              <Pressable
                key={l.id}
                onPress={() => router.push(`/s/${encodeURIComponent(l.stock.ticker)}`)}
                style={styles.dataRow}
              >
                <Text style={styles.dataPrimary} numberOfLines={1}>
                  ${l.stock.ticker} · {l.stock.displayName}
                </Text>
                <Text style={styles.dataSub}>{relativeTime(l.createdAt)}</Text>
              </Pressable>
            ))
          )}
        </Section>

        <Section
          title={`Reports against · ${detail.reportsAgainst.length}`}
          trailing={
            detail.reportsAgainst.length > 0 ? (
              <AmountSelector
                value={reportsLimit}
                onChange={setReportsLimit}
                options={LIMIT_OPTIONS}
                total={detail.reportsAgainst.length}
              />
            ) : null
          }
        >
          {detail.reportsAgainst.length === 0 ? (
            <EmptyRow text="No reports." />
          ) : (
            applyLimit(detail.reportsAgainst, reportsLimit).map((r) => (
              <View key={r.id} style={styles.dataRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.dataPrimary} numberOfLines={1}>
                    {r.reason.replace(/_/g, ' ').toLowerCase()}
                  </Text>
                  <Text style={styles.dataSub} numberOfLines={2}>
                    {r.reporter ? `by @${r.reporter.username} · ` : ''}
                    {relativeTime(r.createdAt)}
                    {r.detail ? ` — ${r.detail}` : ''}
                  </Text>
                </View>
                <Text style={[styles.statusPill, statusStyle(r.status)]}>
                  {r.status.toLowerCase()}
                </Text>
              </View>
            ))
          )}
        </Section>
      </ScrollView>

      <UserActionSheet
        userId={u.id}
        username={u.username}
        currentRole={u.isAdmin ? 'ADMIN' : null}
        banned={Boolean(banned)}
        mode={mode}
        onClose={() => setMode('idle')}
        onChanged={() => void load()}
      />
    </View>
  );
}

function Chrome({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.chromeBtn} />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function Badge({ label, tone }: { label: string; tone: 'primary' | 'danger' }) {
  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: withAlpha(tone === 'danger' ? colors.danger : colors.primary, 0.18),
          borderColor: withAlpha(tone === 'danger' ? colors.danger : colors.primary, 0.5),
        },
      ]}
    >
      <Text
        style={[styles.pillText, { color: tone === 'danger' ? colors.danger : colors.primary }]}
      >
        {label}
      </Text>
    </View>
  );
}

function ActionBtn({
  icon: Icon,
  label,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.actionBtn, pressed ? styles.actionBtnPressed : null]}
    >
      <Icon color={colors.textPrimary} size={16} strokeWidth={2.25} />
      <Text style={styles.actionBtnText}>{label}</Text>
    </Pressable>
  );
}

function Section({
  title,
  trailing,
  children,
}: {
  title: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {trailing}
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function EmptyRow({ text }: { text: string }) {
  return <Text style={styles.emptyText}>{text}</Text>;
}

const LIMIT_OPTIONS: ReadonlyArray<AmountChoice> = [4, 8, 'all'];

function applyLimit<T>(rows: T[], limit: AmountChoice): T[] {
  return limit === 'all' ? rows : rows.slice(0, limit);
}

function UserActionSheet({
  userId,
  username,
  currentRole,
  banned,
  mode,
  onClose,
  onChanged,
}: {
  userId: string;
  username: string;
  currentRole: AdminRole | null;
  banned: boolean;
  mode: 'idle' | 'adjust' | 'strike' | 'role' | 'ban';
  onClose: () => void;
  onChanged: () => void;
}) {
  const insets = useSafeAreaInsets();
  const api = useApi();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitAdjust() {
    const parsed = Number.parseFloat(amount);
    if (Number.isNaN(parsed) || parsed === 0) {
      Alert.alert('Invalid amount', 'Enter a positive or negative dollar value.');
      return;
    }
    if (!reason.trim()) {
      Alert.alert('Reason required', 'Tell future-you why you adjusted this balance.');
      return;
    }
    setBusy(true);
    try {
      const cents = BigInt(Math.round(parsed * 100));
      await api.adminAdjustBalance(userId, {
        amountCents: cents.toString(),
        reason: reason.trim(),
      });
      onChanged();
      close();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitBan(days: number | null) {
    if (!reason.trim()) {
      Alert.alert('Reason required', 'A ban needs a written reason for the mod log.');
      return;
    }
    setBusy(true);
    try {
      await api.adminBanUser(userId, { reason: reason.trim(), days });
      onChanged();
      close();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitUnban() {
    setBusy(true);
    try {
      await api.adminUnbanUser(userId);
      onChanged();
      close();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function submitStrike() {
    if (!reason.trim()) {
      Alert.alert('Reason required', 'A strike needs a written reason.');
      return;
    }
    setBusy(true);
    try {
      await api.adminIssueStrike(userId, {
        reason: reason.trim(),
        evidence: evidence.trim() || null,
      });
      onChanged();
      close();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  async function setRole(role: AdminRole) {
    setBusy(true);
    try {
      await api.adminSetUserRole(userId, { role });
      onChanged();
      close();
    } catch (err) {
      surfaceMutationError(err);
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setAmount('');
    setReason('');
    setEvidence('');
    onClose();
  }

  if (mode === 'idle') return null;

  return (
    <Modal
      visible={true}
      transparent
      animationType="slide"
      onRequestClose={close}
      presentationStyle="overFullScreen"
    >
      <Pressable style={styles.backdrop} onPress={close}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
        >
          <View style={styles.dragHandle} />
          <Text style={styles.sheetTitle}>@{username}</Text>
          <Text style={styles.sheetSub}>
            {mode === 'adjust'
              ? 'Adjust balance'
              : mode === 'strike'
                ? 'Issue strike'
                : mode === 'ban'
                  ? 'Ban user'
                  : 'Set admin role'}
          </Text>

          {mode === 'adjust' ? (
            <>
              <Text style={styles.fieldLabel}>Amount (dollars; negative debits)</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="e.g. -1000 or 500"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
                keyboardType="numbers-and-punctuation"
              />
              <Text style={styles.fieldLabel}>Reason</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="e.g. Refund duplicate purchase"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <SubmitRow
                onCancel={close}
                onSubmit={() => void submitAdjust()}
                busy={busy}
                label="Apply"
              />
            </>
          ) : null}

          {mode === 'strike' ? (
            <>
              <Text style={styles.fieldLabel}>Reason (required)</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="e.g. Harassing comment after warning"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>Evidence (optional)</Text>
              <TextInput
                value={evidence}
                onChangeText={setEvidence}
                placeholder="Comment id, stock id, screenshot URL…"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <SubmitRow
                onCancel={close}
                onSubmit={() => void submitStrike()}
                busy={busy}
                label="Issue strike"
                danger
              />
            </>
          ) : null}

          {mode === 'ban' ? (
            <>
              {banned ? (
                <>
                  <Text style={styles.fieldLabel}>Active ban</Text>
                  <BanRow
                    label="Unban user"
                    sub="Lifts the global write-gate. Strikes are preserved."
                    onPress={() => void submitUnban()}
                  />
                  <Text style={styles.fieldLabel}>Or replace with a new ban</Text>
                </>
              ) : null}
              <Text style={styles.fieldLabel}>Reason (required)</Text>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder="e.g. Repeated harassment after strike"
                placeholderTextColor={colors.textSecondary}
                style={styles.input}
              />
              <Text style={styles.fieldLabel}>Duration</Text>
              <View style={{ gap: spacing.sm }}>
                <BanRow label="24 hours" sub="Quick cooldown" onPress={() => void submitBan(1)} />
                <BanRow
                  label="7 days"
                  sub="Standard punishment window"
                  onPress={() => void submitBan(7)}
                />
                <BanRow
                  label="Forever"
                  sub="No reactivation without admin override"
                  danger
                  onPress={() => void submitBan(null)}
                />
              </View>
              {busy ? (
                <View style={{ alignItems: 'center', marginTop: spacing.sm }}>
                  <StockWarsDots size="md" />
                </View>
              ) : null}
            </>
          ) : null}

          {mode === 'role' ? (
            <View style={{ gap: spacing.sm }}>
              <RoleRow
                icon={Hammer}
                label="Admin"
                active={currentRole === 'ADMIN'}
                onPress={() => void setRole('ADMIN')}
              />
              <RoleRow
                icon={Eye}
                label="Watcher"
                active={currentRole === 'WATCHER'}
                onPress={() => void setRole('WATCHER')}
              />
              <RoleRow
                icon={UserIcon}
                label="None"
                active={!currentRole}
                onPress={() => void setRole('NONE')}
              />
              {busy ? <StockWarsDots size="md" /> : null}
            </View>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function SubmitRow({
  onCancel,
  onSubmit,
  busy,
  label,
  danger,
}: {
  onCancel: () => void;
  onSubmit: () => void;
  busy: boolean;
  label: string;
  danger?: boolean;
}) {
  return (
    <View style={styles.submitRow}>
      <Pressable onPress={onCancel} style={styles.secondaryBtn}>
        <Text style={styles.secondaryBtnText}>Cancel</Text>
      </Pressable>
      <Pressable
        onPress={onSubmit}
        disabled={busy}
        style={[
          styles.primaryBtn,
          danger ? styles.dangerBtn : null,
          busy ? styles.btnDisabled : null,
        ]}
      >
        {busy ? (
          <StockWarsDots size="md" tone="onLime" />
        ) : (
          <Text style={styles.primaryBtnText}>{label}</Text>
        )}
      </Pressable>
    </View>
  );
}

function BalanceSparkline({ rows }: { rows: AdminUserDetailResponse['balanceHistory'] }) {
  // Render the user's balance over time as a path. Server returns
  // rows newest-first, so reverse to plot oldest → newest left-to-right.
  if (rows.length < 2) return null;
  const ordered = [...rows].reverse();
  const balances = ordered.map((r) => Number(BigInt(r.balanceAfterCents)) / 100);
  const min = Math.min(...balances);
  const max = Math.max(...balances);
  const range = max - min || 1;
  // viewBox coordinate system — actual render size scales to 100% width
  const W = 100;
  const H = 32;
  const padY = 3;
  const points = balances.map((b, i) => {
    const x = (W * i) / (balances.length - 1);
    const y = H - padY - ((b - min) / range) * (H - padY * 2);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const d = `M${points.join(' L')}`;
  const fillD = `${d} L${W},${H} L0,${H} Z`;
  const startCents = BigInt(ordered[0].balanceAfterCents);
  const endCents = BigInt(ordered[ordered.length - 1].balanceAfterCents);
  const delta = endCents - startCents;
  const positive = delta >= 0n;
  const stroke = positive ? colors.success : colors.danger;
  const fill = positive ? withAlpha(colors.success, 0.15) : withAlpha(colors.danger, 0.15);
  return (
    <View style={styles.sparklineWrap}>
      <View style={styles.sparklineHeader}>
        <Text style={styles.sparklineNow}>
          {formatDollars(endCents.toString(), { compact: true })}
        </Text>
        <Text style={[styles.sparklineDelta, { color: stroke }]}>
          {positive ? '+' : ''}
          {formatDollars(delta.toString(), { compact: true })}
        </Text>
      </View>
      <Svg width="100%" height={48} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <Path d={fillD} fill={fill} stroke="none" />
        <Path
          d={d}
          stroke={stroke}
          strokeWidth={0.8}
          fill="none"
          vectorEffect="non-scaling-stroke"
        />
      </Svg>
      <View style={styles.sparklineLabels}>
        <Text style={styles.sparklineLabel}>
          {formatDollars(BigInt(Math.round(min * 100)).toString(), { compact: true })} low
        </Text>
        <Text style={styles.sparklineLabel}>
          {formatDollars(BigInt(Math.round(max * 100)).toString(), { compact: true })} high
        </Text>
      </View>
    </View>
  );
}

function BanRow({
  label,
  sub,
  danger,
  onPress,
}: {
  label: string;
  sub: string;
  danger?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.banRow,
        danger ? styles.banRowDanger : null,
        pressed ? styles.banRowPressed : null,
      ]}
    >
      <Text style={[styles.banRowLabel, danger ? styles.banRowLabelDanger : null]}>{label}</Text>
      <Text style={styles.banRowSub}>{sub}</Text>
    </Pressable>
  );
}

function RoleRow({
  icon: Icon,
  label,
  active,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.roleRow,
        active ? styles.roleRowActive : null,
        pressed ? styles.roleRowPressed : null,
      ]}
    >
      <Icon color={active ? colors.primary : colors.textPrimary} size={16} strokeWidth={2.25} />
      <Text style={[styles.roleRowText, active ? styles.roleRowTextActive : null]}>{label}</Text>
    </Pressable>
  );
}

function surfaceMutationError(err: unknown) {
  if (err instanceof ApiError && err.status === 403) {
    Alert.alert('Read-only', "Watchers can't mutate. Hand off to an admin.");
  } else {
    Alert.alert('Could not save', 'Try again, or use the web admin.');
  }
}

function tickerOf(stock: AdminUserDetailResponse['trades'][number]['stock']): string {
  return stock.forceDeletedAt && stock.originalTicker ? stock.originalTicker : stock.ticker;
}

function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86_400)}d`;
}

function statusStyle(status: string) {
  if (status === 'APPROVED') return { color: colors.success };
  if (status === 'REJECTED' || status === 'DUPLICATE') return { color: colors.textSecondary };
  return { color: colors.goldAccent };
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
  chromeTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
  },

  scroll: { padding: spacing.lg, gap: spacing.md },
  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },

  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  heroHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  heroName: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  heroEmail: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },

  statsRow: { flexDirection: 'row', gap: spacing.sm },
  stat: {
    flex: 1,
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  statValue: { fontFamily: 'Menlo', fontWeight: '800', fontSize: 15, color: colors.textPrimary },
  statLabel: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: 2,
  },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  metaLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.textSecondary,
    textTransform: 'uppercase',
  },
  metaValue: { fontFamily: 'Menlo', fontSize: 11, color: colors.textPrimary },
  metaDot: { color: colors.textSecondary, fontSize: 11, marginHorizontal: 2 },
  warning: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.danger,
    fontWeight: '700',
  },

  actionsRow: { flexDirection: 'row', gap: spacing.sm },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  actionBtnText: { color: colors.textPrimary, fontWeight: '700' },

  pill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  pillText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  section: { gap: 6 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionTitle: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  sectionBody: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  dataRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    minHeight: 50,
  },
  dataPrimary: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
  dataSub: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 2 },
  dataAmount: { fontFamily: 'Menlo', fontSize: 13, fontWeight: '700' },
  pnlUp: { color: colors.success },
  pnlDown: { color: colors.danger },
  strike: { textDecorationLine: 'line-through', color: colors.textSecondary },
  statusPill: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
  },
  sheetTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing.xs },
  sheetSub: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary },

  fieldLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  input: {
    minHeight: 44,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.textPrimary,
    fontSize: 14,
  },

  submitRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  primaryBtn: {
    flex: 1,
    minHeight: 44,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtn: { backgroundColor: colors.danger },
  primaryBtnText: { color: colors.background, fontWeight: '800' },
  btnDisabled: { opacity: 0.6 },
  secondaryBtn: {
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: colors.textPrimary, fontWeight: '700' },

  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  roleRowActive: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.08),
  },
  roleRowPressed: { opacity: 0.92 },
  roleRowText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  roleRowTextActive: { color: colors.primary },

  sparklineWrap: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    gap: 4,
  },
  sparklineHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  sparklineNow: { color: colors.textPrimary, fontSize: 18, fontWeight: '800', fontFamily: 'Menlo' },
  sparklineDelta: { fontFamily: 'Menlo', fontSize: 12, fontWeight: '700' },
  sparklineLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  sparklineLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.textSecondary,
  },

  banRow: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  banRowDanger: {
    borderColor: withAlpha(colors.danger, 0.5),
    backgroundColor: withAlpha(colors.danger, 0.06),
  },
  banRowPressed: { opacity: 0.85 },
  banRowLabel: { color: colors.textPrimary, fontWeight: '800', fontSize: 14 },
  banRowLabelDanger: { color: colors.danger },
  banRowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
});
