import {
  type AdminStockDetailResponse,
  ApiError,
  formatDollars,
  formatPctOfSupply,
  formatPrice,
} from '@stockwars/api-client';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, ExternalLink, Pencil, Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type AmountChoice, AmountSelector } from '../../../src/components/AmountSelector';
import { OrbitLoaderScreen } from '../../../src/components/OrbitLoader';
import { useApi } from '../../../src/lib/api';
import { withAlpha } from '../../../src/lib/colors';
import { useSession } from '../../../src/lib/session';
import { colors, radius, spacing } from '../../../src/lib/theme';
import { useSafeBack } from '../../../src/lib/use-safe-back';

/**
 * Mobile admin stock detail. Shows the same data shape the web admin
 * page surfaces — headline metrics, status badges, top holders,
 * recent trades, comments, reports — but with a touch-first layout.
 * Watchers can read everything; the destructive actions are gated.
 */
export default function AdminStockDetailScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const router = useRouter();
  const api = useApi();
  const { state } = useSession();
  const isWriteAdmin = state.kind === 'ready' && state.user.isAdmin;

  const { stockId } = useLocalSearchParams<{ stockId: string }>();
  const id = typeof stockId === 'string' ? stockId : '';
  const [data, setData] = useState<AdminStockDetailResponse | null>(null);
  const [acting, setActing] = useState(false);
  // Per-section row caps. Default to 4 so each section stays compact;
  // admins pull more inline via the AmountSelector chip row.
  const [holdersLimit, setHoldersLimit] = useState<AmountChoice>(4);
  const [tradesLimit, setTradesLimit] = useState<AmountChoice>(4);
  const [commentsLimit, setCommentsLimit] = useState<AmountChoice>(4);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.adminGetStockDetail(id);
      setData(res);
    } catch (err) {
      console.warn('[stockwars] adminGetStockDetail failed', err);
    }
  }, [api, id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data) return <OrbitLoaderScreen />;

  const { stock } = data;
  const isRemoved = stock.forceDeletedAt !== null;
  const displayTicker = isRemoved ? (stock.originalTicker ?? stock.ticker) : stock.ticker;
  const displayName = isRemoved ? (stock.originalName ?? stock.displayName) : stock.displayName;
  const totalTrades = data.buyCount + data.sellCount;
  const sellRatio = 1 - data.buyRatio;
  const buyPct = Math.round(data.buyRatio * 100);
  const sellPct = Math.round(sellRatio * 100);

  function confirmDelete() {
    if (acting) return;
    Alert.alert(
      `Force-delete $${stock.ticker}?`,
      'Permanent. Settles all holders at the current price and refunds the creator.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Force delete', style: 'destructive', onPress: () => void forceDelete() },
      ],
    );
  }

  async function forceDelete() {
    setActing(true);
    try {
      await api.adminForceDeleteStock(stock.id, {
        reason: 'mobile admin force-delete',
        settleHolders: true,
        refundCreator: true,
      });
      router.back();
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        Alert.alert('Read-only', "Watchers can't force-delete.");
      } else {
        Alert.alert('Could not delete', 'Try again, or use the web admin.');
      }
    } finally {
      setActing(false);
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle} numberOfLines={1}>
          ${displayTicker}
        </Text>
        <View style={styles.chromeBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.heroBlock}>
          <Text style={styles.h1} numberOfLines={2}>
            ${displayTicker} · {displayName}
          </Text>
          <Text style={styles.heroSub}>
            creator{' '}
            <Text
              style={styles.heroLink}
              onPress={() => router.push(`/admin/users/${encodeURIComponent(stock.creator.id)}`)}
            >
              @{stock.creator.username}
            </Text>{' '}
            · created {new Date(stock.createdAt).toLocaleDateString()}
            {isRemoved ? ' · removed' : ''}
          </Text>
        </View>

        {stock.forceDeletedAt ? (
          <View style={styles.removedBanner}>
            <Text style={styles.removedText}>
              Force-removed {new Date(stock.forceDeletedAt).toLocaleString()}. Hidden from public
              surfaces; holders were settled.
            </Text>
          </View>
        ) : null}

        <View style={styles.badgeRow}>
          {stock.isTrending ? <Text style={[styles.badge, styles.badgeLime]}>trending</Text> : null}
          {stock.status === 'LISTED' ? (
            <Text style={[styles.badge, styles.badgeGold]}>listed</Text>
          ) : null}
          <Text style={[styles.badge, styles.badgeMuted]}>
            status: {stock.status.toLowerCase()}
          </Text>
        </View>

        <View style={styles.cardGrid}>
          <StatCard label="Price" value={formatPrice(stock.priceCentiCents)} />
          <StatCard
            label="Market cap"
            value={formatDollars(stock.marketCapCents, { compact: true })}
          />
          <StatCard label="ATH price" value={formatPrice(stock.athPriceCentiCents)} tone="up" />
          <StatCard
            label="24h volume"
            value={formatDollars(stock.volume24hCents, { compact: true })}
          />
          <StatCard label="Holders" value={String(stock.holderCount)} />
          <StatCard label="Likes" value={String(stock.likeCount)} />
          <StatCard label="Views" value={String(stock.viewerCount)} />
          <StatCard
            label="Listing"
            value={`${stock.listingProgressPct.toFixed(1)}%`}
            tone={stock.listingProgressPct >= 100 ? 'up' : 'neutral'}
          />
        </View>

        <View style={styles.cardGrid}>
          <StatCard label="Lifetime trades" value={String(totalTrades)} wide />
          <View style={[styles.card, styles.cardWide]}>
            <Text style={styles.cardLabel}>Buy / sell mix (lifetime)</Text>
            {totalTrades > 0 ? (
              <>
                <View style={styles.barOuter}>
                  <View style={[styles.barBuy, { flex: data.buyRatio || 0.0001 }]} />
                  <View style={[styles.barSell, { flex: sellRatio || 0.0001 }]} />
                </View>
                <View style={styles.barLegend}>
                  <Text style={styles.legendUp}>{buyPct}% buys</Text>
                  <Text style={styles.legendDown}>{sellPct}% sells</Text>
                </View>
              </>
            ) : (
              <Text style={styles.cardEmpty}>
                No trades yet — bar fills in once activity starts.
              </Text>
            )}
          </View>
        </View>

        {!isRemoved ? (
          <View style={styles.actionRow}>
            {isWriteAdmin ? (
              <>
                <Pressable
                  onPress={() =>
                    Alert.alert('Force-rename', 'Use the web admin to rename a stock.')
                  }
                  style={({ pressed }) => [
                    styles.btn,
                    styles.btnGhost,
                    pressed ? styles.btnPressed : null,
                  ]}
                >
                  <Pencil color={colors.textPrimary} size={14} strokeWidth={2.25} />
                  <Text style={styles.btnGhostText}>Force-rename</Text>
                </Pressable>
                <Pressable
                  onPress={confirmDelete}
                  disabled={acting}
                  style={({ pressed }) => [
                    styles.btn,
                    styles.btnDanger,
                    pressed && !acting ? styles.btnPressed : null,
                    acting ? styles.btnDisabled : null,
                  ]}
                >
                  <Trash2 color={colors.textPrimary} size={14} strokeWidth={2.25} />
                  <Text style={styles.btnDangerText}>Force-delete</Text>
                </Pressable>
              </>
            ) : null}
            <Pressable
              onPress={() =>
                void Linking.openURL(
                  `https://stockwars.app/s/${encodeURIComponent(stock.ticker)}`,
                ).catch(() => {})
              }
              style={({ pressed }) => [
                styles.btn,
                styles.btnGhost,
                pressed ? styles.btnPressed : null,
              ]}
            >
              <ExternalLink color={colors.textPrimary} size={14} strokeWidth={2.25} />
              <Text style={styles.btnGhostText}>Public</Text>
            </Pressable>
          </View>
        ) : null}

        <Section title={`Reports against this stock (${data.reportsAgainst.length})`}>
          {data.reportsAgainst.length === 0 ? (
            <Text style={styles.empty}>No reports.</Text>
          ) : (
            <View style={{ gap: spacing.xs }}>
              {data.reportsAgainst.map((r) => (
                <View key={r.id} style={styles.reportRow}>
                  <View style={styles.reportMeta}>
                    <Text
                      style={[
                        styles.statusPill,
                        r.status === 'PENDING' ? styles.statusPending : styles.statusDone,
                      ]}
                    >
                      {r.status}
                    </Text>
                    <Text style={styles.reportReason}>{r.reason}</Text>
                    <Text style={styles.reportTime}>
                      {new Date(r.createdAt).toLocaleDateString()} · @
                      {r.reporter?.username ?? 'system'}
                    </Text>
                  </View>
                  {r.detail ? <Text style={styles.reportDetail}>{r.detail}</Text> : null}
                </View>
              ))}
            </View>
          )}
        </Section>

        <Section
          title={`Top holders (${data.topHolders.length})`}
          trailing={
            data.topHolders.length > 0 ? (
              <AmountSelector
                value={holdersLimit}
                onChange={setHoldersLimit}
                options={LIMIT_OPTIONS}
                total={data.topHolders.length}
              />
            ) : null
          }
        >
          {data.topHolders.length === 0 ? (
            <Text style={styles.empty}>No holders.</Text>
          ) : (
            <View style={styles.list}>
              {applyLimit(data.topHolders, holdersLimit).map((h) => (
                <Pressable
                  key={h.userId}
                  style={styles.tableRow}
                  onPress={() => router.push(`/admin/users/${encodeURIComponent(h.userId)}`)}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.tableUser}>@{h.username}</Text>
                    <Text style={styles.tableSub}>
                      {Number(h.shares).toLocaleString()} shares ·{' '}
                      {formatPctOfSupply(h.pctOfSupply)}
                    </Text>
                  </View>
                  <Text style={styles.tableValue}>{formatDollars(h.marketValueCents)}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </Section>

        <Section
          title={`Recent trades (${data.recentTrades.length})`}
          trailing={
            data.recentTrades.length > 0 ? (
              <AmountSelector
                value={tradesLimit}
                onChange={setTradesLimit}
                options={LIMIT_OPTIONS}
                total={data.recentTrades.length}
              />
            ) : null
          }
        >
          {data.recentTrades.length === 0 ? (
            <Text style={styles.empty}>No trades yet.</Text>
          ) : (
            <View style={styles.list}>
              {applyLimit(data.recentTrades, tradesLimit).map((t) => (
                <Pressable
                  key={t.id}
                  style={styles.tableRow}
                  onPress={() => router.push(`/admin/users/${encodeURIComponent(t.user.id)}`)}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[t.type === 'BUY' ? styles.tradeBuy : styles.tradeSell]}>
                      {t.type} · @{t.user.username}
                    </Text>
                    <Text style={styles.tableSub}>
                      {new Date(t.createdAt).toLocaleString()} · {Number(t.shares).toLocaleString()}{' '}
                      shares
                    </Text>
                  </View>
                  <Text style={styles.tableValue}>{formatDollars(t.totalCents)}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </Section>

        <Section
          title={`Comments (${data.comments.length})`}
          trailing={
            data.comments.length > 0 ? (
              <AmountSelector
                value={commentsLimit}
                onChange={setCommentsLimit}
                options={LIMIT_OPTIONS}
                total={data.comments.length}
              />
            ) : null
          }
        >
          {data.comments.length === 0 ? (
            <Text style={styles.empty}>No comments.</Text>
          ) : (
            <View style={styles.list}>
              {applyLimit(data.comments, commentsLimit).map((c) => (
                <View
                  key={c.id}
                  style={[styles.commentRow, c.deletedAt ? styles.commentDeleted : null]}
                >
                  <Text style={styles.commentMeta}>
                    @{c.user.username} · {new Date(c.createdAt).toLocaleString()}
                    {c.parentId ? ' · reply' : ''}
                    {c.deletedAt ? ' · deleted' : ''}
                  </Text>
                  <Text style={styles.commentBody}>{c.body}</Text>
                </View>
              ))}
            </View>
          )}
        </Section>
      </ScrollView>
    </View>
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
    <View style={{ gap: spacing.sm }}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionHeader}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

const LIMIT_OPTIONS: ReadonlyArray<AmountChoice> = [4, 8, 'all'];

function applyLimit<T>(rows: readonly T[], limit: AmountChoice): T[] {
  return limit === 'all' ? [...rows] : rows.slice(0, limit);
}

function StatCard({
  label,
  value,
  tone = 'neutral',
  wide,
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'up' | 'down';
  wide?: boolean;
}) {
  const valueColor =
    tone === 'up' ? colors.success : tone === 'down' ? colors.danger : colors.textPrimary;
  return (
    <View style={[styles.card, wide ? styles.cardWide : styles.cardHalf]}>
      <Text style={styles.cardLabel}>{label}</Text>
      <Text style={[styles.cardValue, { color: valueColor }]}>{value}</Text>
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
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },

  scroll: { padding: spacing.lg, paddingBottom: spacing['3xl'], gap: spacing.lg },

  heroBlock: { gap: spacing.xs },
  h1: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' },
  heroSub: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    textTransform: 'lowercase',
  },
  heroLink: { color: colors.primary, textDecorationLine: 'underline' },

  removedBanner: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.danger, 0.4),
    backgroundColor: withAlpha(colors.danger, 0.1),
    padding: spacing.md,
  },
  removedText: { fontFamily: 'Menlo', fontSize: 12, color: colors.danger },

  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  badge: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  badgeLime: { backgroundColor: withAlpha(colors.primary, 0.2), color: colors.primary },
  badgeGold: { backgroundColor: withAlpha(colors.goldAccent, 0.2), color: colors.goldAccent },
  badgeMuted: { backgroundColor: colors.surfaceElev, color: colors.textSecondary },

  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  cardHalf: { flexBasis: '47%', flexGrow: 1, minWidth: 140 },
  cardWide: { flexBasis: '100%', flexGrow: 1 },
  cardLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  cardValue: { fontSize: 18, fontWeight: '800', marginTop: 4 },
  cardEmpty: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary, marginTop: 6 },

  barOuter: {
    flexDirection: 'row',
    marginTop: 10,
    height: 10,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    overflow: 'hidden',
  },
  barBuy: { backgroundColor: colors.success },
  barSell: { backgroundColor: colors.danger },
  barLegend: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  legendUp: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.5,
    color: colors.success,
    fontWeight: '700',
  },
  legendDown: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.5,
    color: colors.danger,
    fontWeight: '700',
  },

  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  btnGhost: { backgroundColor: colors.surface, borderColor: colors.border },
  btnGhostText: { color: colors.textPrimary, fontWeight: '700' },
  btnDanger: {
    backgroundColor: withAlpha(colors.danger, 0.15),
    borderColor: withAlpha(colors.danger, 0.4),
  },
  btnDangerText: { color: colors.danger, fontWeight: '800' },
  btnPressed: { opacity: 0.88 },
  btnDisabled: { opacity: 0.6 },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sectionHeader: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  empty: { color: colors.textSecondary, fontSize: 13 },

  list: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: spacing.sm,
  },
  tableUser: { color: colors.primary, fontFamily: 'Menlo', fontSize: 13, fontWeight: '700' },
  tableSub: { color: colors.textSecondary, fontFamily: 'Menlo', fontSize: 11, marginTop: 2 },
  tableValue: { color: colors.textPrimary, fontFamily: 'Menlo', fontSize: 13, fontWeight: '700' },
  tradeBuy: { color: colors.success, fontFamily: 'Menlo', fontSize: 13, fontWeight: '700' },
  tradeSell: { color: colors.danger, fontFamily: 'Menlo', fontSize: 13, fontWeight: '700' },

  reportRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
  },
  reportMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  statusPill: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  statusPending: { backgroundColor: withAlpha(colors.goldAccent, 0.2), color: colors.goldAccent },
  statusDone: { backgroundColor: colors.surfaceElev, color: colors.textSecondary },
  reportReason: { fontFamily: 'Menlo', fontSize: 11, color: colors.textPrimary, fontWeight: '700' },
  reportTime: { fontFamily: 'Menlo', fontSize: 10, color: colors.textSecondary },
  reportDetail: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },

  commentRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 2,
  },
  commentDeleted: { opacity: 0.5 },
  commentMeta: { fontFamily: 'Menlo', fontSize: 10, color: colors.textSecondary },
  commentBody: { color: colors.textPrimary, fontSize: 13, lineHeight: 18 },
});
