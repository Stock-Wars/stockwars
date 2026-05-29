import {
  ApiError,
  type ChartRange,
  type StockDetailResponse,
  formatDollars,
  formatPctOfSupply,
  formatPrice,
} from '@stockwars/api-client';
import { listingProgressPct, priceCentiCents } from '@stockwars/config';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronLeft, Eye, Flame } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CandlestickChart } from '../../src/components/CandlestickChart';
import { ChangeBadge } from '../../src/components/ChangeBadge';
import { LikeButton } from '../../src/components/LikeButton';
import { LineChartView } from '../../src/components/LineChartView';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { ReportButton } from '../../src/components/ReportButton';
import { ShareButton } from '../../src/components/ShareButton';
import { StockComments } from '../../src/components/StockComments';
import { StockImage, stockNameColor } from '../../src/components/StockImage';
import { StockWarsDots } from '../../src/components/StockWarsDots';
import { StyledUsername } from '../../src/components/StyledUsername';
import { TradePanel } from '../../src/components/TradePanel';
import { VerifiedCheckmark } from '../../src/components/VerifiedCheckmark';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { mergeLiveCandle } from '../../src/lib/merge-live-candle';
import { useSession } from '../../src/lib/session';
import { siteOrigin } from '../../src/lib/site-origin';
import { type StockUpdatePayload, useStockLive } from '../../src/lib/socket';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useDeferredLoading } from '../../src/lib/use-deferred-loading';
import { useSafeBack } from '../../src/lib/use-safe-back';

const RECENT_TRADES_CAP = 50;
type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type LoadState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      detail: StockDetailResponse;
      candles: Candle[];
      bucketSeconds: number;
    }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string };

/**
 * Stock detail screen — the most important surface in the app. Web's
 * stock-detail-shell.tsx is 1400 lines; the mobile port keeps the same
 * data flow but compresses to a single scrolling view:
 *
 *   [back / report] header
 *   identity (logo + name + ticker + creator + price + change)
 *   sparkline (1d range from /priceHistory)
 *   trade panel (TradePanel.tsx — handles buy/sell + MAX + quote)
 *   stats grid (market cap, holders, 24h volume, ATH)
 *   listing progress (lime bar, when not yet listed)
 *   top holders
 *   recent trades
 *   comments
 *
 * Live updates: useStockLive subscribes to `stock:updated` on the
 * stock's room. The merge math is identical to web's applyLiveUpdate.
 */
export default function StockDetailScreen() {
  const { ticker } = useLocalSearchParams<{ ticker: string }>();
  const api = useApi();
  const session = useSession();
  // Destructure `reload` to a stable identity. Closing over the full
  // `session` object would re-run this effect on every session state
  // change — and calling `session.reload()` mutates session state, so
  // depending on `session` produced an infinite load → reload → load
  // cycle that left the spinner spinning forever.
  const sessionReload = session.reload;
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const onBack = useSafeBack();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  // Stable identity — the previous inline callback was a new
  // function every render, so the RangeStrip's effect (which
  // depends on `onCandlesLoaded`) re-ran constantly and the
  // 3-dot loader never settled. With useCallback the function
  // identity stays put across renders.
  const handleCandlesLoaded = useCallback((next: Candle[], bucket: number) => {
    setState((prev) =>
      prev.kind === 'ready' ? { ...prev, candles: next, bucketSeconds: bucket } : prev,
    );
  }, []);

  const load = useCallback(async () => {
    if (!ticker) return;
    try {
      const detail = await api.getStockByTicker(ticker);
      let candles: Candle[] = [];
      let bucketSeconds = 0;
      try {
        const history = await api.priceHistory(detail.stock.id, '1m');
        candles = history.candles;
        bucketSeconds = history.bucketSeconds;
      } catch (err) {
        // Non-fatal — the rest of the screen renders fine without a chart.
        console.warn('[stockwars] priceHistory failed', err);
      }
      // Record view as fire-and-forget; refresh session in parallel
      // with state-set so a slow /me doesn't gate the visible page.
      void api.recordStockView(detail.stock.id).catch(() => {});
      void sessionReload();
      setState({ kind: 'ready', detail, candles, bucketSeconds });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'not_found' });
      } else {
        console.error('[stockwars] stock detail load failed', err);
        setState({ kind: 'error', message: 'Could not load stock.' });
      }
    }
  }, [api, ticker, sessionReload]);

  useEffect(() => {
    setState({ kind: 'loading' });
    void load();
  }, [load]);

  const liveStockId = state.kind === 'ready' ? state.detail.stock.id : null;
  useStockLive(liveStockId, (payload) => {
    setState((prev) => {
      if (prev.kind !== 'ready') return prev;
      if (prev.detail.stock.id !== payload.stockId) return prev;
      // Two updates per socket event:
      //   1) Identity block (price, holders, market cap) via
      //      applyLiveUpdate — same shape the web uses.
      //   2) Candle chart — fold the new trade into the live
      //      bucket. The mergeLiveCandle helper handles both
      //      "extend current candle" and "append new bucket".
      const nextCandles = mergeLiveCandle(prev.candles, prev.bucketSeconds, payload);
      return {
        ...prev,
        detail: applyLiveUpdate(prev.detail, payload),
        candles: nextCandles,
      };
    });
  });

  const cashBalanceCents = session.state.kind === 'ready' ? session.state.user.cashBalance : '0';

  const showLoader = useDeferredLoading(state.kind === 'loading');
  if (state.kind === 'loading') {
    if (!showLoader) return null;
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <OrbitLoaderScreen />
      </View>
    );
  }
  if (state.kind === 'not_found') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome ticker={ticker ?? ''} onBack={onBack} />
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>No such ticker.</Text>
          <Text style={styles.errorCopy}>${ticker} hasn't been launched yet.</Text>
        </View>
      </View>
    );
  }
  if (state.kind === 'error') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome ticker={ticker ?? ''} onBack={onBack} />
        <View style={styles.errorBox}>
          <Text style={styles.errorTitle}>{state.message}</Text>
          <Pressable onPress={() => void load()} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { detail, candles } = state;
  const {
    stock,
    creator,
    topHolders,
    recentTrades,
    priceChangePct,
    priceChangeWindow,
    concentrationWarning,
    isTrending,
  } = detail;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome
        ticker={stock.ticker}
        onBack={onBack}
        shareBps={Math.round(priceChangePct * 100)}
        reportTarget={stock.id}
        displayName={stock.displayName}
        priceCentiCents={stock.priceCentiCents}
      />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Identity
          detail={detail}
          priceChangePct={priceChangePct}
          priceChangeWindow={priceChangeWindow}
          isTrending={isTrending}
          creator={creator}
          onLikeChange={({ liked, count }) =>
            setState((prev) =>
              prev.kind === 'ready'
                ? {
                    ...prev,
                    detail: {
                      ...prev.detail,
                      viewerLiked: liked,
                      stock: { ...prev.detail.stock, likeCount: count },
                    },
                  }
                : prev,
            )
          }
        />

        <ChartCard
          stockId={stock.id}
          liveCandles={candles}
          liveBucketSeconds={state.bucketSeconds}
          onCandlesLoaded={handleCandlesLoaded}
        />

        <TradePanel detail={detail} cashBalanceCents={cashBalanceCents} onTraded={load} />

        <StatsGrid detail={detail} />

        {stock.status !== 'LISTED' ? <ListingProgress detail={detail} /> : null}

        {/* Comments live above the holders/trades cards — most-used
            engagement surface, so it shouldn't be buried below dense
            tables you have to scroll past. */}
        <StockComments stockId={stock.id} />

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>Top holders</Text>
            {concentrationWarning ? (
              <View style={styles.warnPill}>
                <Text style={styles.warnPillText}>Concentrated</Text>
              </View>
            ) : null}
          </View>
          {topHolders.length === 0 ? (
            <Text style={styles.emptyCopy}>No holders yet.</Text>
          ) : (
            <View style={{ gap: spacing.xs }}>
              {topHolders.slice(0, 10).map((h) => (
                <Pressable
                  key={h.userId}
                  onPress={() => router.push(`/u/${encodeURIComponent(h.username)}`)}
                  style={({ pressed }) => [
                    styles.holderRow,
                    pressed ? styles.holderRowPressed : null,
                  ]}
                >
                  <Text style={styles.holderName}>
                    <StyledUsername username={h.username} cosmetics={h} style={styles.holderName} />
                    {h.isCreator ? <Text style={styles.creatorBadge}> CREATOR</Text> : null}
                  </Text>
                  <Text style={styles.holderPct}>{formatPctOfSupply(h.pctOfSupply)}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Recent trades</Text>
          {recentTrades.length === 0 ? (
            <Text style={styles.emptyCopy}>No trades yet.</Text>
          ) : (
            <View style={{ gap: spacing.xs, marginTop: spacing.sm }}>
              {recentTrades.slice(0, 20).map((t) => {
                const isBuy = t.type === 'BUY';
                return (
                  <Pressable
                    key={t.id}
                    onPress={() => router.push(`/u/${encodeURIComponent(t.username)}`)}
                    style={({ pressed }) => [
                      styles.tradeRow,
                      pressed ? styles.tradeRowPressed : null,
                    ]}
                  >
                    <StyledUsername username={t.username} cosmetics={t} style={styles.tradeUser} />
                    <View
                      style={[styles.tradePill, isBuy ? styles.tradePillBuy : styles.tradePillSell]}
                    >
                      <Text
                        style={[
                          styles.tradePillText,
                          { color: isBuy ? colors.success : colors.danger },
                        ]}
                      >
                        {t.type}
                      </Text>
                    </View>
                    <Text style={styles.tradeAmount}>{formatDollars(t.totalCents)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function TopChrome({
  ticker,
  onBack,
  shareBps,
  reportTarget,
  displayName,
  priceCentiCents,
}: {
  ticker: string;
  onBack: () => void;
  shareBps?: number | null;
  /** Stock id for the Report dialog. Omitted when the screen is in
   *  a loading / not-found state — no share / report affordance to
   *  render. */
  reportTarget?: string | null;
  displayName?: string | null;
  /** Centi-cents price for the TikTok preview modal — when present
   *  the TikTok share button opens the 9:16 mock instead of the
   *  generic share-sheet hand-off. */
  priceCentiCents?: string | null;
}) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTicker}>${ticker}</Text>
      <View style={styles.chromeActions}>
        {ticker && reportTarget ? (
          <ReportButton
            targetType="STOCK"
            targetId={reportTarget}
            targetLabel={`$${ticker}${displayName ? ` — ${displayName}` : ''}`}
          />
        ) : null}
        {ticker ? (
          <ShareButton
            message={{
              context: 'stock',
              data: {
                ticker,
                change24hBps: shareBps ?? null,
                url: `${siteOrigin()}/s/${encodeURIComponent(ticker)}`,
                ...(displayName ? { displayName } : {}),
                ...(priceCentiCents !== undefined && priceCentiCents !== null
                  ? { priceCentiCents }
                  : {}),
              },
            }}
          />
        ) : null}
      </View>
    </View>
  );
}

function Identity({
  detail,
  priceChangePct,
  priceChangeWindow,
  isTrending,
  creator,
  onLikeChange,
}: {
  detail: StockDetailResponse;
  priceChangePct: number;
  priceChangeWindow: '24h' | 'since_launch';
  isTrending: boolean;
  creator: StockDetailResponse['creator'];
  onLikeChange: (next: { liked: boolean; count: number }) => void;
}) {
  const router = useRouter();
  const { stock } = detail;
  const tinted = stockNameColor({
    customImageUrl: stock.customImageUrl,
    customColorPrimary: stock.customColorPrimary,
    customColorAccent: stock.customColorAccent,
  });
  return (
    <View style={styles.identity}>
      <View style={styles.identityRow}>
        <StockImage
          ticker={stock.ticker}
          customImageUrl={stock.customImageUrl}
          customColorPrimary={stock.customColorPrimary}
          customColorAccent={stock.customColorAccent}
          size={72}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.statusRow}>
            <Text style={styles.statusText}>
              {stock.status === 'LISTED' ? 'Listed' : 'Active'}
              {creator ? '  ·  by ' : ''}
              {creator ? (
                <StyledUsername
                  username={creator.username}
                  cosmetics={creator}
                  style={styles.creatorLink}
                  onPress={() => router.push(`/u/${encodeURIComponent(creator.username)}`)}
                  suppressHighlighting
                />
              ) : null}
            </Text>
            {isTrending ? (
              <View style={styles.trendingPill}>
                <Flame size={9} color={colors.primary} strokeWidth={2.5} />
                <Text style={styles.trendingPillText}>Trending</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.heroName, tinted ? { color: tinted } : null]} numberOfLines={2}>
            {stock.displayName}
          </Text>
          <View style={styles.tickerRow}>
            <Text style={styles.tickerText}>${stock.ticker}</Text>
            {stock.isVerified ? <VerifiedCheckmark size={16} /> : null}
            <View style={styles.metricsCluster}>
              <LikeButton
                stockId={stock.id}
                liked={detail.viewerLiked}
                count={stock.likeCount}
                onUpdated={onLikeChange}
              />
              <View style={styles.viewerWrap}>
                <Eye size={12} color={colors.textSecondary} strokeWidth={2.25} />
                <Text style={styles.viewerCount}>{stock.viewerCount}</Text>
              </View>
            </View>
          </View>
          {/* Description sits right under the ticker line so the
              "what this stock is" reads before the price hero.
              Matches the web layout. */}
          {stock.description ? <Text style={styles.description}>{stock.description}</Text> : null}
        </View>
      </View>
      <View style={styles.priceBlock}>
        <Text style={styles.priceHero}>{formatPrice(stock.priceCentiCents)}</Text>
        <ChangeBadge
          pct={priceChangePct}
          window={priceChangeWindow === '24h' ? '24h' : 'since launch'}
          size="md"
        />
      </View>
    </View>
  );
}

const RANGE_OPTIONS: ReadonlyArray<{ key: ChartRange; label: string }> = [
  { key: '1m', label: '1m' },
  { key: '5m', label: '5m' },
  { key: '15m', label: '15m' },
  { key: '1h', label: '1h' },
  { key: '4h', label: '4h' },
  { key: '1d', label: '1d' },
  { key: 'all', label: 'All' },
] as const;

function ChartCard({
  stockId,
  liveCandles,
  liveBucketSeconds,
  onCandlesLoaded,
}: {
  stockId: string;
  /** Candle array owned by the screen — receives live socket
   *  updates so the chart can tick in real time without going
   *  out and back in. */
  liveCandles: Candle[];
  liveBucketSeconds: number;
  /** Called when the user picks a different time range; lets the
   *  screen replace its candle state so subsequent live updates
   *  fold into the new range's buckets. */
  onCandlesLoaded: (candles: Candle[], bucketSeconds: number) => void;
}) {
  const api = useApi();
  // Card padding is spacing.lg on both sides + the page is itself
  // padded spacing.lg on both sides — subtract both to get the
  // inner chart width.
  const width = Dimensions.get('window').width - spacing.lg * 2 - spacing.lg * 2;
  const [range, setRange] = useState<ChartRange>('1m');
  const [view, setView] = useState<'candles' | 'line'>('candles');
  const [reloading, setReloading] = useState(false);
  // Skip the first run of the range effect — the screen already
  // loaded `1m` data into `liveCandles` before this component
  // mounted, so re-fetching the same range on first paint would
  // flash the three-dot loader for no real reason. After that the
  // effect runs normally for every range change.
  const skipFirstFetch = useRef(true);

  useEffect(() => {
    if (skipFirstFetch.current) {
      skipFirstFetch.current = false;
      setReloading(false);
      return;
    }
    let cancelled = false;
    setReloading(true);
    void (async () => {
      try {
        const res = await api.priceHistory(stockId, range);
        if (!cancelled) onCandlesLoaded(res.candles, res.bucketSeconds);
      } catch (err) {
        console.warn('[stockwars] priceHistory failed', err);
      } finally {
        if (!cancelled) setReloading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, stockId, range, onCandlesLoaded]);

  const candles = liveCandles;
  void liveBucketSeconds; // used by the screen's socket folder

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>
          {RANGE_OPTIONS.find((r) => r.key === range)?.label ?? range}
        </Text>
        <View style={styles.chartViewToggle}>
          {(['candles', 'line'] as const).map((v) => (
            <Pressable
              key={v}
              onPress={() => setView(v)}
              style={[styles.chartViewBtn, view === v ? styles.chartViewBtnActive : null]}
              accessibilityRole="button"
              accessibilityLabel={`Show ${v} chart`}
            >
              <Text
                style={[styles.chartViewBtnText, view === v ? styles.chartViewBtnTextActive : null]}
              >
                {v === 'candles' ? 'Candles' : 'Line'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {candles.length === 0 ? (
        <Text style={styles.emptyCopy}>No trades yet.</Text>
      ) : view === 'candles' ? (
        <CandlestickChart candles={candles} width={width} height={180} />
      ) : (
        <LineChartView candles={candles} width={width} height={180} />
      )}

      <View style={styles.rangeRow}>
        {RANGE_OPTIONS.map((r) => {
          const active = r.key === range;
          return (
            <Pressable
              key={r.key}
              onPress={() => setRange(r.key)}
              style={[styles.rangeBtn, active ? styles.rangeBtnActive : null]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.rangeBtnText, active ? styles.rangeBtnTextActive : null]}>
                {r.label}
              </Text>
            </Pressable>
          );
        })}
        {reloading ? (
          <View style={{ marginLeft: 'auto' }}>
            <StockWarsDots size="md" />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function StatsGrid({ detail }: { detail: StockDetailResponse }) {
  const { stock } = detail;
  return (
    <View style={styles.statsGrid}>
      <Stat label="Market cap" value={formatDollars(stock.marketCapCents, { compact: true })} />
      <Stat label="Holders" value={String(stock.holderCount)} />
      <Stat label="24h volume" value={formatDollars(stock.volume24hCents, { compact: true })} />
      <Stat label="ATH price" value={formatPrice(stock.athPriceCentiCents)} />
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.dim}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function ListingProgress({ detail }: { detail: StockDetailResponse }) {
  const pct = Math.min(100, detail.stock.listingProgressPct);
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>Listing progress</Text>
        <Text style={styles.dim}>{formatPctOfSupply(detail.stock.listingProgressPct)}</Text>
      </View>
      <Text style={styles.dim}>Locked at $1M cashIn.</Text>
      <View style={styles.progressBar}>
        <View style={[styles.progressFill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

function applyLiveUpdate(
  detail: StockDetailResponse,
  payload: StockUpdatePayload,
): StockDetailResponse {
  const cashIn = BigInt(payload.cashIn);
  const sharesOut = BigInt(payload.sharesOut);
  const maxCashIn = BigInt(payload.maxCashInCents);
  const updatedStock: StockDetailResponse['stock'] = {
    ...detail.stock,
    cashIn: payload.cashIn,
    sharesOut: payload.sharesOut,
    priceCents: payload.priceCents,
    priceCentiCents: priceCentiCents(cashIn, sharesOut).toString(),
    marketCapCents: payload.marketCapCents,
    holderCount: payload.holderCount,
    volume24hCents: payload.volume24hCents,
    listingProgressPct: listingProgressPct(cashIn),
    maxCashInCents: payload.maxCashInCents,
    athPriceCentiCents: priceCentiCents(maxCashIn, 0n).toString(),
  };
  // Live trade payloads don't carry the trader's cosmetics. Use
  // null defaults — the StyledUsername falls back to plain text
  // until the next full /api/stocks/<ticker> fetch refreshes the
  // row with real cosmetic data.
  const incoming = {
    id: payload.latestTrade.id,
    userId: payload.latestTrade.userId,
    stockId: payload.stockId,
    type: payload.latestTrade.side,
    shares: '0',
    pricePerShareCents: '0',
    totalCents: payload.latestTrade.totalCents,
    feeCents: '0',
    createdAt: payload.latestTrade.timestamp,
    username: payload.latestTrade.username,
    vipUsernameColor: null,
    vipUsernameGlow: false,
    vipBadgeIds: [] as string[],
    profileImageUrl: null,
    prestigeBadges: [] as never[],
    equippedBadge: null,
    effectiveBadge: null,
  };
  const deduped = detail.recentTrades.filter((t) => t.id !== incoming.id);
  const recentTrades = [incoming, ...deduped].slice(0, RECENT_TRADES_CAP);
  return { ...detail, stock: updatedStock, recentTrades };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing['3xl'],
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },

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
  chromeActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  chromeTicker: { fontFamily: 'Menlo', fontSize: 16, color: colors.textPrimary, fontWeight: '700' },

  errorBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    padding: spacing.lg,
  },
  errorTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  errorCopy: { color: colors.textSecondary, fontSize: 14 },
  retryBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  retryText: { color: colors.textPrimary, fontWeight: '600' },

  identity: { gap: spacing.md },
  identityRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  statusRow: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
  statusText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  creatorLink: { color: colors.textPrimary, fontWeight: '700' },
  trendingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: withAlpha(colors.primary, 0.1),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.3),
  },
  trendingPillText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.primary,
    fontWeight: '700',
  },
  heroName: {
    color: colors.textPrimary,
    fontSize: 30,
    fontWeight: '800',
    lineHeight: 34,
    marginTop: 2,
  },
  tickerRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: spacing.sm },
  tickerText: { fontFamily: 'Menlo', fontSize: 14, color: colors.textSecondary },
  metricsCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginLeft: 'auto',
  },
  viewerWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewerCount: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },

  priceBlock: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  priceHero: { fontFamily: 'Menlo', fontSize: 38, color: colors.primary, fontWeight: '800' },
  description: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },

  chartViewToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.full,
    padding: 3,
    gap: 2,
  },
  chartViewBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  chartViewBtnActive: { backgroundColor: colors.primary },
  chartViewBtnText: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  chartViewBtnTextActive: { color: colors.background },

  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: spacing.sm,
  },
  rangeBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
  },
  rangeBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  rangeBtnText: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  rangeBtnTextActive: { color: colors.background },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  emptyCopy: { color: colors.textSecondary, fontSize: 14 },

  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  statTile: {
    flexGrow: 1,
    flexBasis: '46%',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  statValue: { fontFamily: 'Menlo', fontSize: 15, color: colors.textPrimary },

  progressBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceElev,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },

  warnPill: {
    backgroundColor: withAlpha(colors.danger, 0.2),
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  warnPillText: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.danger,
    fontWeight: '700',
  },
  holderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
  },
  holderRowPressed: { backgroundColor: colors.surfaceElev },
  holderName: { fontFamily: 'Menlo', color: colors.textPrimary, fontSize: 13 },
  creatorBadge: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    color: colors.goldAccent,
    fontWeight: '700',
  },
  holderPct: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 13 },

  tradeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: radius.sm,
  },
  tradeRowPressed: { backgroundColor: colors.surfaceElev },
  tradeUser: { fontFamily: 'Menlo', fontSize: 13, color: colors.textPrimary, flex: 1 },
  tradePill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  tradePillBuy: { backgroundColor: withAlpha(colors.success, 0.2) },
  tradePillSell: { backgroundColor: withAlpha(colors.danger, 0.2) },
  tradePillText: { fontFamily: 'Menlo', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  tradeAmount: { fontFamily: 'Menlo', fontSize: 13, color: colors.textSecondary },
});
