'use client';

import { OrbitLoaderMini } from '@/components/orbit-loader';
import { type StockUpdatePayload, useStockLive } from '@/hooks/use-stock-live';
import {
  HIGHLIGHT_DOWN_COLOR,
  HIGHLIGHT_UP_COLOR,
  VOLUME_BUY_COLOR,
  VOLUME_SELL_COLOR,
  candlePriceScaleOptions,
  candlestickSeriesOptions,
  chartLayoutOptions,
  lineSeriesOptions,
  resolveMonoFontFamily,
  volumeOverlayPriceScaleOptions,
  volumeSeriesOptions,
  watermarkOptions,
} from '@/lib/chart-theme';
import { BUCKET_FOR_RANGE, bucketStart, nextCandleForTrade } from '@/lib/price-history-aggregation';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { Candle, ChartRange } from '@stockwars/api-client';
import { priceCentiCents as computePriceCentiCents } from '@stockwars/config';
import {
  CandlestickSeries,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type ITextWatermarkPluginApi,
  LineSeries,
  type TickMarkFormatter,
  type Time,
  type UTCTimestamp,
  createChart,
  createTextWatermark,
} from 'lightweight-charts';
import { Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type ChartType = 'candles' | 'line';
type PriceSeries = ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>;

/**
 * The price-history endpoint returns dollars-as-floats with sub-penny
 * precision (server-side curve replay; see apps/api/src/routes/stocks.ts).
 * We feed those numbers straight into lightweight-charts — no client-
 * side unit conversion. Live updates use `priceCentiCents(...)`
 * (1 unit = $0.0001) divided by CENTI_CENTS_PER_DOLLAR so the unit
 * stays consistent across SSR data, fetched data, and live broadcasts.
 */
const CENTI_CENTS_PER_DOLLAR = 10_000;

/**
 * Autoscale clamp pad. 0.5% keeps the latest price from kissing the
 * axis edge while letting small price moves take more vertical pixels
 * — ties the candles to the actual data span so the chart reads as
 * "tall" rather than "padded with whitespace."
 */
const PRICE_RANGE_PAD_RATIO = 0.005;

type PriceRange = { min: number; max: number };

const RANGES: ChartRange[] = ['1m', '5m', '15m', '1h', '4h', '1d', 'all'];
const RANGE_LABEL: Record<ChartRange, string> = {
  '1m': '1M',
  '5m': '5M',
  '15m': '15M',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
  all: 'ALL',
};
/**
 * Auto-zoom defaults. Combined with the locked barSpacing in
 * chart-theme, these produce constant-width candles (~6 px body) at
 * any data density. Pump.fun-style: pack as many candles as fit
 * while keeping universal candle dimensions.
 *
 * For fixed timeframes the visual progresses with candle count:
 *   - sparse (< SPARSE_THRESHOLD)        → centered cluster
 *   - medium (SPARSE_THRESHOLD..MAX-1)   → all candles, right-anchored
 *   - dense (>= MAX_VISIBLE)             → last MAX_VISIBLE, right-anchored
 *
 * ALL view shows the ENTIRE candle set end-to-end with the locked
 * barSpacing floor relaxed so 100+ candles compress to fit.
 */
const MAX_VISIBLE = 120;
const SPARSE_THRESHOLD = 40;
const RIGHT_OFFSET = 12;
const LOCKED_BAR_SPACING = 8;

export type StockChartProps = {
  stockId: string;
  ticker: string;
  /** Optional initial candles for the default range to avoid an empty paint. */
  initialCandles?: Candle[];
  initialRange?: ChartRange;
};

export function StockChart({
  stockId,
  ticker,
  initialCandles,
  initialRange = '5m',
}: StockChartProps) {
  const api = useAuthedApi();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<PriceSeries | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const watermarkRef = useRef<ITextWatermarkPluginApi<Time> | null>(null);
  const lastCandleRef = useRef<Candle | null>(null);
  const candlesRef = useRef<Candle[]>(initialCandles ?? []);
  // Bucket size the SERVER used to compute the active candles. For
  // fixed timeframes (1m..1d) this matches BUCKET_FOR_RANGE; for ALL,
  // the server picks adaptively based on stock age, so we track its
  // chosen value here. Live updates use this ref instead of
  // BUCKET_FOR_RANGE so a new trade lands in the correct bucket and
  // merges into / extends the latest candle properly.
  const serverBucketSecondsRef = useRef<number>(BUCKET_FOR_RANGE[initialRange].bucketSeconds);
  // Tracks the candle the crosshair is currently over so the
  // hover-highlight handler only re-applies styles when the hovered
  // candle actually changes (not on every mousemove).
  const hoveredTimeRef = useRef<number | null>(null);
  // Tight Y-axis clamp. Read by the active series' autoscaleInfoProvider
  // on every chart redraw, so updating the ref is enough — no need to
  // re-applyOptions on each data change. Null means "no data yet, fall
  // back to default autoscale" (which gracefully handles empty state).
  const priceRangeRef = useRef<PriceRange | null>(
    initialCandles && initialCandles.length > 0 ? computePriceRange(initialCandles) : null,
  );

  const [type, setType] = useState<ChartType>('candles');
  const [range, setRange] = useState<ChartRange>(initialRange);
  const [loading, setLoading] = useState(false);

  // Latest type/range for handlers without retriggering effects each render.
  const typeRef = useRef(type);
  typeRef.current = type;
  const rangeRef = useRef(range);
  rangeRef.current = range;

  // 1. Create the chart once per (stockId, ticker). Series get their own
  // effects so type/range toggles don't tear the whole chart down.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      ...chartLayoutOptions,
      layout: {
        ...chartLayoutOptions.layout,
        // Resolve next/font's randomized family from the CSS variable so
        // chart canvas labels match the rest of the page's mono text.
        fontFamily: resolveMonoFontFamily(),
      },
      timeScale: {
        ...chartLayoutOptions.timeScale,
        // X-axis labels show REAL bucket timestamps even though candles
        // pack adjacently with no time gaps. Format depth scales to the
        // active range: HH:MM for fine timeframes, "Mon DD HH:MM" for
        // mid, "Mon DD" for daily/all. Reads rangeRef.current at format
        // time so it follows the timeframe toggle without rebuilding the
        // chart.
        tickMarkFormatter: ((time, _tickMarkType, locale) => {
          const date = new Date((time as number) * 1000);
          const range = rangeRef.current;
          if (range === '1m' || range === '5m' || range === '15m') {
            return date.toLocaleTimeString(locale, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
          }
          if (range === '1h' || range === '4h') {
            return date.toLocaleString(locale, {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
          }
          return date.toLocaleDateString(locale, {
            month: 'short',
            day: 'numeric',
          });
        }) satisfies TickMarkFormatter,
      },
      width: container.clientWidth,
      height: container.clientHeight,
      autoSize: false,
    });
    chartRef.current = chart;

    const pane = chart.panes()[0];
    if (pane) watermarkRef.current = createTextWatermark(pane, watermarkOptions(ticker));

    // Hover highlight: when the crosshair lands on a candle, brighten
    // it. Implemented via setData of the full styled array because
    // lightweight-charts v5's series.update(point) only allows
    // modifying the LATEST bar — passing an older one throws "Cannot
    // update oldest data". Dedupe via hoveredTimeRef keeps this from
    // firing on every mousemove, only on actual change of hovered
    // candle. Skipped for line view.
    chart.subscribeCrosshairMove((param) => {
      const candleSeries = priceSeriesRef.current;
      if (!candleSeries || typeRef.current !== 'candles') return;
      const newTime = (param.time as number | undefined) ?? null;
      if (newTime === hoveredTimeRef.current) return;
      hoveredTimeRef.current = newTime;
      (candleSeries as ISeriesApi<'Candlestick'>).setData(
        toCandlestickData(candlesRef.current, newTime),
      );
    });

    // ResizeObserver → applyOptions, throttled to one rAF per layout pass.
    let rafId: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        chart.applyOptions({ width, height });
      });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      watermarkRef.current?.detach();
      watermarkRef.current = null;
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [ticker]);

  // 2. Volume overlay. Single pane, separate scale (`priceScaleId: ''`).
  // Lives across the whole chart lifetime — independent of type toggle.
  // The overlay scale is created lazily by lightweight-charts the first
  // time a series references it, so we configure its margins AFTER
  // addSeries — calling priceScale('').applyOptions before throws
  // "incorrect ID".
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const v = chart.addSeries(HistogramSeries, volumeSeriesOptions);
    v.priceScale().applyOptions(volumeOverlayPriceScaleOptions);
    v.setData(toVolumeData(candlesRef.current));
    volumeSeriesRef.current = v;
    return () => {
      if (chart && volumeSeriesRef.current) {
        chart.removeSeries(volumeSeriesRef.current);
        volumeSeriesRef.current = null;
      }
    };
  }, []);

  // 3. (Re)create the active price series on type toggle. We also
  // reapply the candle scale margins (top: 0.1, bottom: 0.4) here so
  // the overlay-volume layout survives type toggles.
  // The series gets an autoscaleInfoProvider that reads from
  // priceRangeRef on every redraw — this overrides lightweight-charts'
  // default autoscale (which over-pads tiny price ranges into wild
  // -0.08 → +0.12 spans on sub-cent stocks).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (priceSeriesRef.current) {
      chart.removeSeries(priceSeriesRef.current);
      priceSeriesRef.current = null;
    }
    // Stale hover state can't reference a real bar after the series is
    // recreated.
    hoveredTimeRef.current = null;
    const autoscaleInfoProvider = () => {
      const range = priceRangeRef.current;
      if (!range) return null;
      return {
        priceRange: {
          minValue: range.min * (1 - PRICE_RANGE_PAD_RATIO),
          maxValue: range.max * (1 + PRICE_RANGE_PAD_RATIO),
        },
      };
    };
    let s: PriceSeries;
    if (type === 'candles') {
      s = chart.addSeries(CandlestickSeries, {
        ...candlestickSeriesOptions,
        autoscaleInfoProvider,
      });
      s.setData(toCandlestickData(candlesRef.current));
    } else {
      s = chart.addSeries(LineSeries, {
        ...lineSeriesOptions,
        autoscaleInfoProvider,
      });
      s.setData(toLineData(candlesRef.current, serverBucketSecondsRef.current));
    }
    s.priceScale().applyOptions(candlePriceScaleOptions);
    priceSeriesRef.current = s;
  }, [type]);

  // 4. Fetch fresh bucketed candles when the range changes. ALWAYS
  // refetch — never re-bucket cached data client-side. The server
  // returns carryover-filled, contiguous candles so timeframe switches
  // produce uniform-width candles instead of compressing sparse data.
  // SSR seed is honored only on the very first run for the default range.
  const isFirstRangeFetch = useRef(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const seededHistory =
      isFirstRangeFetch.current &&
      initialCandles &&
      initialCandles.length > 0 &&
      range === initialRange;
    if (seededHistory && initialCandles) {
      candlesRef.current = initialCandles;
      lastCandleRef.current = initialCandles.at(-1) ?? null;
      priceRangeRef.current = computePriceRange(initialCandles);
      const series = priceSeriesRef.current;
      if (series && type === 'candles') {
        (series as ISeriesApi<'Candlestick'>).setData(toCandlestickData(initialCandles));
      } else if (series) {
        (series as ISeriesApi<'Line'>).setData(
          toLineData(initialCandles, serverBucketSecondsRef.current),
        );
      }
      volumeSeriesRef.current?.setData(toVolumeData(initialCandles));
      applyAutoZoom(chartRef.current, initialCandles.length, range);
    }
    isFirstRangeFetch.current = false;
    (async () => {
      try {
        const candlesRes = await api.priceHistory(stockId, range);
        if (cancelled) return;
        // TEMP debug log — Phases 3.1.10 + 3.1.11 + 3.1.15 verification.
        //   wicks: prove math is right (only appears with mixed BUY/SELL)
        //   bucketSeconds: confirm ALL adaptive sizing differs from
        //                  fixed timeframes
        //   lastCandleAge: confirm latest candle anchors to right edge
        //                  even when old, no empty present-time gap
        // Remove once verified.
        const _wickCount = candlesRes.candles.filter(
          (c) => c.high > Math.max(c.open, c.close) || c.low < Math.min(c.open, c.close),
        ).length;
        const _lastCandleTime = candlesRes.candles.at(-1)?.time ?? null;
        const _lastCandleAgeSec =
          _lastCandleTime === null ? null : Math.floor(Date.now() / 1000) - _lastCandleTime;
        // eslint-disable-next-line no-console
        console.log(
          '[stock-chart] fetched',
          range,
          'candles=',
          candlesRes.candles.length,
          'bucketSeconds=',
          candlesRes.bucketSeconds,
          'with-wicks=',
          _wickCount,
          'last-candle-age-s=',
          _lastCandleAgeSec,
        );
        candlesRef.current = candlesRes.candles;
        lastCandleRef.current = candlesRes.candles.at(-1) ?? null;
        priceRangeRef.current = computePriceRange(candlesRes.candles);
        // Server's chosen bucket size — authoritative for live updates.
        serverBucketSecondsRef.current = candlesRes.bucketSeconds;
        // Stale hover state can't reference a real bar after a fresh
        // dataset arrives.
        hoveredTimeRef.current = null;
        const series = priceSeriesRef.current;
        if (series && type === 'candles') {
          (series as ISeriesApi<'Candlestick'>).setData(toCandlestickData(candlesRes.candles));
        } else if (series) {
          (series as ISeriesApi<'Line'>).setData(
            toLineData(candlesRes.candles, candlesRes.bucketSeconds),
          );
        }
        volumeSeriesRef.current?.setData(toVolumeData(candlesRes.candles));
        applyAutoZoom(chartRef.current, candlesRes.candles.length, range);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [stockId, range, api, initialCandles, initialRange, type]);

  // 5. Live updates. Each broadcast either updates or extends the
  // latest candle and recolors the latest volume bar. Uses
  // series.update() (incremental) per v5 docs — setData() is for full
  // replacement and is more expensive.
  const onLiveUpdate = useCallback((payload: StockUpdatePayload) => {
    const priceSeries = priceSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!priceSeries) return;
    const cashIn = BigInt(payload.cashIn);
    const sharesOut = BigInt(payload.sharesOut);
    // Sub-penny dollars to match the server's price-history response.
    // priceCents() would re-introduce the cent-quantization bug.
    const newPriceDollars =
      Number(computePriceCentiCents(cashIn, sharesOut)) / CENTI_CENTS_PER_DOLLAR;
    const tradeUnixSeconds = Math.floor(new Date(payload.latestTrade.timestamp).getTime() / 1000);
    const tradeVolumeDollars = Number(payload.latestTrade.totalCents) / 100;
    // Use the server's reported bucket size (set on each fetch). Falls
    // back to BUCKET_FOR_RANGE for the initial render before the first
    // fetch lands. Critical for the ALL view where the bucket size
    // depends on the stock's age, not the static range label.
    const bucketSeconds = serverBucketSecondsRef.current;
    const bucket = bucketStart(tradeUnixSeconds, bucketSeconds);

    const next = nextCandleForTrade(
      lastCandleRef.current,
      tradeUnixSeconds,
      newPriceDollars,
      bucketSeconds,
    );
    // Roll up volume in DOLLARS to match the server's response shape.
    // We don't track per-bucket buy/sell volume splits between
    // broadcasts, so volume color falls out of the candle's own
    // close/open direction at render time.
    const sameBucket = lastCandleRef.current?.time === bucket;
    next.volume = (sameBucket ? (lastCandleRef.current?.volume ?? 0) : 0) + tradeVolumeDollars;
    lastCandleRef.current = next;

    const cache = candlesRef.current;
    if (cache.length && cache[cache.length - 1]?.time === next.time) {
      cache[cache.length - 1] = next;
    } else {
      cache.push(next);
    }

    // Expand the autoscale clamp if this trade pushed price beyond the
    // existing range. O(1) per update; the provider reads the ref on
    // every redraw.
    const range = priceRangeRef.current;
    if (!range) {
      priceRangeRef.current = { min: newPriceDollars, max: newPriceDollars };
    } else {
      if (newPriceDollars < range.min) range.min = newPriceDollars;
      if (newPriceDollars > range.max) range.max = newPriceDollars;
    }

    if (typeRef.current === 'candles') {
      (priceSeries as ISeriesApi<'Candlestick'>).update(toCandlestickPoint(next));
    } else {
      (priceSeries as ISeriesApi<'Line'>).update(toLinePoint(next));
    }
    volumeSeries?.update(toVolumePoint(next));
  }, []);
  useStockLive(stockId, onLiveUpdate);

  // Chart container takes up most of the viewport height — pump.fun-
  // sized vertical canvas. Capped so it never balloons on tall
  // monitors. Mobile gets a smaller cap so the trade panel below the
  // chart stays usable on the same scroll.
  const chartHeightClass = useMemo(() => 'h-[min(70vh,600px)] md:h-[min(75vh,720px)]', []);

  // Manual zoom buttons. On mobile, pinch is awkward when one hand is
  // already holding the phone — explicit +/- give a one-thumb way in.
  // We zoom by narrowing/widening the visible logical range around its
  // center, and relax `minBarSpacing` so zoom-out keeps working past
  // the auto-zoom's locked 8 px. The next data load / range toggle
  // resets minBarSpacing back to LOCKED_BAR_SPACING via applyAutoZoom.
  const handleZoom = useCallback((factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const ts = chart.timeScale();
    const visible = ts.getVisibleLogicalRange();
    if (!visible) return;
    const center = (visible.from + visible.to) / 2;
    const halfWidth = (visible.to - visible.from) / 2;
    // Clamp: never narrower than 4 candle slots (loses context), never
    // wider than 1,500 (the chart would render gridlines but no usable
    // candles — pointless).
    const newHalf = Math.max(2, Math.min(halfWidth * factor, 750));
    if (factor > 1) {
      // Zooming OUT — let bars compress past the default 8 px lock so
      // more data fits. Floor at 1 px so individual bars stay legible.
      ts.applyOptions({ minBarSpacing: 1 });
    }
    ts.setVisibleLogicalRange({ from: center - newHalf, to: center + newHalf });
  }, []);

  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-border">
          {(['candles', 'line'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`px-3 py-1 font-mono text-xs uppercase tracking-wider transition-colors ${
                type === t
                  ? 'bg-brand-lime text-brand-midnight'
                  : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="inline-flex overflow-hidden rounded-md border border-border">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3 py-1 font-mono text-xs uppercase tracking-wider transition-colors ${
                range === r
                  ? 'bg-brand-lime text-brand-midnight'
                  : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
              }`}
            >
              {RANGE_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <div className={`relative w-full ${chartHeightClass}`}>
        {/* `touch-pan-y` (touch-action: pan-y) tells the browser the
            chart container yields VERTICAL gestures to the document
            (so the page scrolls under a thumb that lands on the
            chart) while keeping HORIZONTAL pans + pinch-zoom for the
            chart itself. Matches the `vertTouchDrag: false` /
            `pinch: true` config in chart-theme.ts. Without this, iOS
            Safari sometimes captured the first vertical drag inside
            the canvas before the chart could decline it. */}
        <div ref={containerRef} className="absolute inset-0 touch-pan-y" />
        {/* Manual zoom buttons — primary on mobile (pinch is fiddly
            one-handed), still handy on desktop. Top-left clears the
            right-side price axis, the bottom time axis, and the
            top-right loading spinner. Explicit z-10 keeps them above
            lightweight-charts' own absolutely-positioned canvas /
            axis layers, which otherwise drew right over the buttons
            on initial mount. */}
        <div className="pointer-events-none absolute left-2 top-2 z-10 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => handleZoom(0.65)}
            aria-label="Zoom in"
            className="pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border border-brand-lime/40 bg-brand-midnight/85 text-brand-lime shadow-lg backdrop-blur transition-colors hover:bg-brand-surfaceElev active:bg-brand-surfaceElev"
          >
            <Plus size={20} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.55)}
            aria-label="Zoom out"
            className="pointer-events-auto inline-flex h-10 w-10 items-center justify-center rounded-full border border-brand-lime/40 bg-brand-midnight/85 text-brand-lime shadow-lg backdrop-blur transition-colors hover:bg-brand-surfaceElev active:bg-brand-surfaceElev"
          >
            <Minus size={20} strokeWidth={2.5} />
          </button>
        </div>
        {loading ? (
          <div className="pointer-events-none absolute right-2 top-2">
            <OrbitLoaderMini />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * After every full data load (initial + timeframe switch), set the
 * visible logical range explicitly so candles render at the locked
 * barSpacing (8 px) regardless of count. We don't run this on live
 * tick updates — that would yank the user's manual scroll position.
 *
 * fitContent() is intentionally avoided in all branches: it stretches
 * candles to fill the chart width, defeating the locked-spacing goal.
 *
 * Layout rules:
 *   - 0 candles → no-op
 *   - >= MAX_VISIBLE → show the last MAX_VISIBLE candles, latest
 *     pinned to the right with RIGHT_OFFSET breathing room (dense
 *     histories read best when the most recent action sits where the
 *     eye lands).
 *   - <  MAX_VISIBLE → center the cluster inside the chart's actual
 *     pixel width. We compute how many `LOCKED_BAR_SPACING`-wide
 *     slots fit in the time axis canvas, split the surplus evenly
 *     left/right of the data, and set that as the visible range.
 *
 * Why pixel-width instead of a static logical window: setting a
 * narrower logical range than the canvas can fit at `minBarSpacing`
 * forces lightweight-charts to silently widen the range — and it
 * widens to the RIGHT, which dragged the cluster left of center on
 * mobile every time. Sizing the range to match the canvas exactly
 * means the chart never has to "correct" us.
 */
function applyAutoZoom(chart: IChartApi | null, candleCount: number, range: ChartRange): void {
  if (!chart) return;
  const ts = chart.timeScale();

  ts.applyOptions({ minBarSpacing: LOCKED_BAR_SPACING });
  if (candleCount === 0) return;

  const lastIndex = candleCount - 1;

  if (candleCount >= MAX_VISIBLE) {
    const from = lastIndex - MAX_VISIBLE;
    const to = lastIndex + RIGHT_OFFSET;
    // eslint-disable-next-line no-console
    console.log('[applyAutoZoom] DENSE', { range, candleCount, from, to });
    ts.setVisibleLogicalRange({ from, to });
    return;
  }

  // Centered cluster. Use the chart's reported time-axis width
  // (excluding the right-side price scale) so the slot count matches
  // what the chart will actually paint. `ts.width()` returns 0 before
  // the chart has measured itself; in that case we fall back to a
  // logical-window estimate that's good enough for first paint, and
  // the resize/init flow will re-run applyAutoZoom once the real
  // width is known.
  const axisWidthPx = ts.width();
  const slotsThatFit =
    axisWidthPx > 0
      ? Math.max(Math.floor(axisWidthPx / LOCKED_BAR_SPACING), candleCount + 2)
      : Math.max(candleCount * 3, SPARSE_THRESHOLD);
  const emptySlots = Math.max(slotsThatFit - candleCount, 0);
  const leftPadding = Math.floor(emptySlots / 2);
  const rightPadding = emptySlots - leftPadding;
  const from = -leftPadding;
  const to = lastIndex + rightPadding;
  // eslint-disable-next-line no-console
  console.log('[applyAutoZoom] CENTERED', {
    range,
    candleCount,
    axisWidthPx,
    slotsThatFit,
    leftPadding,
    rightPadding,
    from,
    to,
  });
  ts.setVisibleLogicalRange({ from, to });
}

function computePriceRange(candles: Candle[]): PriceRange | null {
  if (candles.length === 0) return null;
  // Consider only real-trade buckets when finding min/max. Carryover
  // candles all sit at prev_close, so they'd just echo the existing
  // range — no information gained, and they'd anchor the range to a
  // stale price after the live market moves on.
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let saw = false;
  for (const c of candles) {
    if (c.volume === 0) continue;
    saw = true;
    if (c.low < min) min = c.low;
    if (c.high > max) max = c.high;
  }
  // Fallback when every candle is carryover (rare — only on a stock
  // whose entire window has no trades, then a refresh): seed from the
  // single shared price.
  if (!saw) {
    const c = candles[0];
    if (c) {
      min = c.close;
      max = c.close;
    }
  }
  return { min, max };
}

/**
 * Convert server candles to the chart's data point array. Optionally
 * highlights the bar at `hoveredTime` with brighter colors — used by
 * the crosshair hover handler to give tactile per-candle feedback.
 * Pass `null` (or omit) for the default unhighlighted styling.
 */
function toCandlestickData(candles: Candle[], hoveredTime: number | null = null) {
  return candles.map((c) => toCandlestickPoint(c, hoveredTime));
}

/**
 * Convert a server candle to the chart's data point. Server already
 * sends dollars with sub-penny precision, so OHLC pass straight
 * through. When the candle matches `hoveredTime`, override its body /
 * border / wick to the brighter highlight tone so the user feels the
 * hover.
 */
function toCandlestickPoint(c: Candle, hoveredTime: number | null = null) {
  const point = {
    time: c.time as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  };
  if (hoveredTime === null || c.time !== hoveredTime) return point;
  const highlight = c.close >= c.open ? HIGHLIGHT_UP_COLOR : HIGHLIGHT_DOWN_COLOR;
  return {
    ...point,
    color: highlight,
    borderColor: highlight,
    wickColor: highlight,
  };
}

/**
 * Map server candles to the line-series points the chart consumes.
 *
 * Single-candle special case: with one point, lightweight-charts
 * paints a flat horizontal stub at the close price — visually
 * indistinguishable from "nothing happened." When there's only one
 * candle we instead synthesize a TWO-point line that ramps from the
 * candle's low (one bucket earlier) up to the close (at the candle's
 * timestamp). The result is a steep upward slope that visually
 * mirrors the candle that would have rendered in candle view, so the
 * chart still tells a story even on brand-new stocks with one trade.
 *
 * Multi-candle path is the unchanged map-to-close.
 */
function toLineData(candles: Candle[], bucketSeconds: number) {
  if (candles.length === 1) {
    const c = candles[0];
    if (!c) return [];
    return [
      { time: (c.time - bucketSeconds) as UTCTimestamp, value: c.low },
      { time: c.time as UTCTimestamp, value: c.close },
    ];
  }
  return candles.map(toLinePoint);
}

function toLinePoint(c: Candle) {
  return { time: c.time as UTCTimestamp, value: c.close };
}

function toVolumeData(candles: Candle[]) {
  return candles.map(toVolumePoint);
}

function toVolumePoint(c: Candle) {
  return {
    time: c.time as UTCTimestamp,
    value: c.volume,
    // Color from the candle's own direction since `netSide` is gone
    // from the response. 40% alpha so volume recedes behind candles.
    color: c.close >= c.open ? VOLUME_BUY_COLOR : VOLUME_SELL_COLOR,
  };
}
