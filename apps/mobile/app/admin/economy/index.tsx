import { type AdminEconomyPayload, formatDollars } from '@stockwars/api-client';
import { Stack } from 'expo-router';
import { BarChart3, ChevronLeft } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../../src/components/OrbitLoader';
import { useApi } from '../../../src/lib/api';
import { withAlpha } from '../../../src/lib/colors';
import { colors, radius, spacing } from '../../../src/lib/theme';
import { useSafeBack } from '../../../src/lib/use-safe-back';

/**
 * Admin → Economy. Mirrors apps/web's admin economy panel: total
 * money supply, today's trade volume, buy/sell split, and the
 * top-20 transactions of the day. Read-only — adjustments live on
 * the user detail page.
 */
export default function AdminEconomyScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const [data, setData] = useState<AdminEconomyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.adminGetEconomy();
      setData(res);
    } catch (err) {
      console.warn('[stockwars] adminGetEconomy failed', err);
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
  if (!data) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Chrome title="Economy" onBack={onBack} />
        <View style={styles.empty}>
          <Text style={styles.emptyText}>Could not load economy.</Text>
        </View>
      </View>
    );
  }

  const buyPct = Math.round(data.buyRatio * 100);
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Chrome title="Economy" onBack={onBack} />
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
          <BarChart3 color={colors.primary} size={22} strokeWidth={2.25} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.h1}>Money supply</Text>
            <Text style={styles.heroSub}>
              As of {new Date(data.generatedAt).toLocaleTimeString()}
            </Text>
          </View>
        </View>

        <View style={styles.bigMetric}>
          <Text style={styles.dim}>Total cash in circulation</Text>
          <Text style={styles.bigNumber}>
            {formatDollars(data.totalBalanceCents, { compact: true, compactThreshold: 1_000 })}
          </Text>
        </View>

        <View style={styles.metricsRow}>
          <Metric label="Total users" value={data.userCount.toLocaleString('en-US')} />
          <Metric label="Total stocks" value={data.stockCount.toLocaleString('en-US')} />
        </View>

        <View style={styles.metricsRow}>
          <Metric label="Trades today" value={data.tradesToday.toLocaleString('en-US')} />
          <Metric label="Stocks per user" value={data.stocksCreatedPerUser.toFixed(2)} />
        </View>

        <View style={styles.metricsRow}>
          <Metric label="Buys today" value={data.buyCount.toLocaleString('en-US')} accent="up" />
          <Metric
            label="Sells today"
            value={data.sellCount.toLocaleString('en-US')}
            accent="down"
          />
        </View>

        <View style={styles.buyBar}>
          <View style={[styles.buyBarFill, { width: `${buyPct}%` }]} />
          <Text style={styles.buyBarLabel}>
            {buyPct}% buys · {100 - buyPct}% sells
          </Text>
        </View>

        <Text style={styles.sectionHeader}>Top transactions today</Text>
        {data.topTransactionsToday.length === 0 ? (
          <Text style={styles.emptyText}>Quiet day.</Text>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {data.topTransactionsToday.map((t) => {
              const amount = BigInt(t.amountCents);
              const positive = amount >= 0n;
              return (
                <View key={t.id} style={styles.txRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.txUser}>@{t.username}</Text>
                    <Text style={styles.txReason}>{t.reason}</Text>
                  </View>
                  <Text style={[styles.txAmount, positive ? styles.pnlUp : styles.pnlDown]}>
                    {positive ? '+' : ''}
                    {formatDollars(t.amountCents, { compact: true })}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Chrome({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle}>{title}</Text>
      <View style={styles.chromeBtn} />
    </View>
  );
}

function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: 'up' | 'down';
}) {
  return (
    <View style={styles.metric}>
      <Text style={styles.dim}>{label}</Text>
      <Text
        style={[
          styles.metricValue,
          accent === 'up' ? styles.pnlUp : accent === 'down' ? styles.pnlDown : null,
        ]}
      >
        {value}
      </Text>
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
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  scroll: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing['2xl'] },

  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  h1: { color: colors.textPrimary, fontSize: 26, fontWeight: '800' },
  heroSub: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },

  bigMetric: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: 4,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  bigNumber: {
    fontFamily: 'Menlo',
    fontSize: 36,
    fontWeight: '800',
    color: colors.primary,
  },

  metricsRow: { flexDirection: 'row', gap: spacing.sm },
  metric: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  metricValue: { fontFamily: 'Menlo', fontSize: 18, fontWeight: '800', color: colors.textPrimary },
  pnlUp: { color: colors.success },
  pnlDown: { color: colors.danger },

  buyBar: {
    height: 28,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.danger, 0.18),
    overflow: 'hidden',
    justifyContent: 'center',
  },
  buyBarFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    backgroundColor: withAlpha(colors.success, 0.45),
  },
  buyBarLabel: {
    textAlign: 'center',
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.textPrimary,
    fontWeight: '700',
  },

  sectionHeader: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginTop: spacing.md,
  },

  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  txUser: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  txReason: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  txAmount: { fontFamily: 'Menlo', fontSize: 14, fontWeight: '700' },

  empty: { padding: spacing.xl, alignItems: 'center' },
  emptyText: { color: colors.textSecondary, fontSize: 14 },
});
