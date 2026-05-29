import { colors, typography } from '@stockwars/design-tokens';
import type {
  CandlestickSeriesPartialOptions,
  DeepPartial,
  HistogramSeriesPartialOptions,
  ChartOptions as LWChartOptions,
  LineSeriesPartialOptions,
  PriceScaleOptions,
  TextWatermarkOptions,
} from 'lightweight-charts';
import { ColorType, CrosshairMode, LineStyle, PriceScaleMode } from 'lightweight-charts';

/**
 * Chart theme follows the official "Price and Volume on a single chart"
 * pattern from the lightweight-charts v5 docs, then overlays Stock Wars
 * brand surfaces (midnight bg, lime/red candles, JetBrains Mono).
 *
 * Hard rules baked in here (matched 1:1 by the chart component):
 *   - Volume is an OVERLAY on the candle pane (`priceScaleId: ''`),
 *     positioned in the bottom 30% via `scaleMargins`. Not a separate
 *     pane — that path has a known v5 issue (#2013) where mixing pane
 *     volume with candle scaleMargins hides the volume axis.
 *   - Candle pane reserves `bottom: 0.4` of its scale for the volume
 *     overlay. `top: 0.1` is the standard tutorial value — auto-scale
 *     hugs the visible range so small price moves still produce
 *     readable candles.
 *   - NEVER call `chart.timeScale().fitContent()`. It stretches
 *     candles to fill the chart width, defeating the locked
 *     barSpacing/minBarSpacing pair below. Use
 *     `setVisibleLogicalRange({ from, to })` exclusively — see
 *     applyAutoZoom in stock-chart.tsx for the centered-cluster vs
 *     last-N logic.
 */
export const chartLayoutOptions: DeepPartial<LWChartOptions> = {
  layout: {
    background: { type: ColorType.Solid, color: colors.background },
    textColor: colors.textSecondary,
    // Canvas fontFamily can't resolve `var(--font-mono)`. We override
    // this at chart creation time via `resolveMonoFontFamily()`; this
    // literal is just a sensible SSR/early-render fallback.
    fontFamily: typography.mono,
    fontSize: 11,
    // TradingView attribution. Apache 2.0 doesn't legally require it.
    attributionLogo: false,
  },
  grid: {
    // Subtle gray gridlines, less visual weight than colors.border at
    // full opacity. The numeric value mirrors the tutorial's
    // rgba(139, 146, 176, 0.1) — colors.textSecondary is 8B92B0 ≈ that.
    vertLines: { color: 'rgba(139, 146, 176, 0.1)', visible: true },
    horzLines: { color: 'rgba(139, 146, 176, 0.1)', visible: true },
  },
  crosshair: {
    // Magnet snaps the crosshair to data points. Better than Normal for
    // a chart where users are trying to inspect specific candles/trades.
    mode: CrosshairMode.Magnet,
    vertLine: {
      color: colors.primary,
      width: 1,
      style: LineStyle.Dotted,
      labelBackgroundColor: colors.primary,
      // Show the time label on the vertical crosshair (formatted by the
      // chart's tickMarkFormatter set in stock-chart.tsx) — this is how
      // the user sees the REAL bucket timestamp even though candles are
      // packed adjacently with no time gaps.
      labelVisible: true,
    },
    horzLine: {
      color: colors.primary,
      width: 1,
      style: LineStyle.Dotted,
      labelBackgroundColor: colors.primary,
      // Price label honors the candle series' priceFormat (4 decimals).
      labelVisible: true,
    },
  },
  rightPriceScale: {
    borderVisible: false,
    textColor: colors.textSecondary,
  },
  timeScale: {
    borderVisible: false,
    timeVisible: true,
    // ALL view's adaptive bucketing can drop to 1-minute buckets; the
    // ranges still benefit from precise tick labels regardless.
    secondsVisible: true,
    // Locked candle slot width: barSpacing == minBarSpacing == 8 means
    // the chart cannot compress slots below 8 px regardless of how many
    // candles we hand it. Combined with applyAutoZoom's explicit
    // visible-range setter, this guarantees a candle is always ~6 px
    // body + 2 px gap, whether the data is 2 trades or 2,000.
    barSpacing: 8,
    minBarSpacing: 8,
    rightOffset: 12,
    fixLeftEdge: false,
    fixRightEdge: false,
    lockVisibleTimeRangeOnResize: true,
    rightBarStaysOnScroll: true,
  },
  // Touch ergonomics. Defaults swallow vertical drags inside the
  // chart, which prevents the page from scrolling when a thumb lands
  // on the chart on mobile. Disabling vertTouchDrag plus the matching
  // `touch-action: pan-y` on the container hand vertical gestures
  // back to the document while horizontal pans still steer the chart.
  // Pinch zoom and kinetic horizontal scroll stay on so two-finger
  // zoom + flick-to-pan feel native.
  handleScroll: {
    mouseWheel: true,
    pressedMouseMove: true,
    horzTouchDrag: true,
    vertTouchDrag: false,
  },
  handleScale: {
    mouseWheel: true,
    pinch: true,
    axisPressedMouseMove: { time: true, price: false },
    axisDoubleClickReset: true,
  },
  kineticScroll: {
    touch: true,
    mouse: false,
  },
};

/**
 * Sub-penny price format. Stock Wars prices live in 4-decimal land
 * (memes can trade at $0.0653); rounding to 2 decimals collapses
 * meaningful moves into the same axis label. Applied at the series
 * level so it propagates to crosshair tooltips AND right-axis
 * gridlines automatically.
 */
const subPennyPriceFormat = {
  type: 'price' as const,
  precision: 4,
  minMove: 0.0001,
};

export const candlestickSeriesOptions: CandlestickSeriesPartialOptions = {
  upColor: colors.success,
  downColor: colors.danger,
  // v5's default 1px border eats most of the body at thin candle widths.
  borderVisible: false,
  // Wicks ON by default in v5, but be explicit so a future refactor
  // can't accidentally hide them via series-level options.
  wickVisible: true,
  // Wicks one tone lighter than the body so they read as distinct lines
  // against the candle fill — without the contrast a $5 trade's narrow
  // wick disappears into the body color.
  wickUpColor: '#6EE7B7',
  wickDownColor: '#FCA5A5',
  // Last-close dashed line clutters thin-candle layouts; the right-axis
  // tag still renders the latest price.
  priceLineVisible: false,
  lastValueVisible: true,
  priceFormat: subPennyPriceFormat,
};

export const lineSeriesOptions: LineSeriesPartialOptions = {
  color: colors.primary,
  lineWidth: 2,
  crosshairMarkerVisible: true,
  crosshairMarkerRadius: 4,
  crosshairMarkerBackgroundColor: colors.primary,
  crosshairMarkerBorderColor: colors.background,
  priceLineVisible: false,
  lastValueVisible: true,
  priceFormat: subPennyPriceFormat,
};

/**
 * Volume series sits on the candle pane as an OVERLAY scale (empty
 * `priceScaleId`). The candle scale's `bottom: 0.4` reserves the lower
 * 40% of the pane; the volume scale's `top: 0.7` keeps bars in the
 * lower 30%. The 10% gap between the two prevents bars from punching
 * into candle space.
 */
export const volumeSeriesOptions: HistogramSeriesPartialOptions = {
  priceFormat: { type: 'volume' },
  priceScaleId: '', // overlay
  // Default color is overridden per-data-point; the per-bar color is
  // what reflects net BUY/SELL pressure for that bucket.
  color: colors.success,
};

/**
 * Tight auto-fit for the candle pane. `top: 0.02` claws back almost
 * all the headroom; `bottom: 0.30` reserves room for the volume
 * overlay (which sits in the bottom ~22% via
 * volumeOverlayPriceScaleOptions); the gap between them is the
 * visual seam. autoScale + the candle series' explicit
 * autoscaleInfoProvider clamp do the heavy lifting on tight Y-axis.
 */
export const candlePriceScaleOptions: DeepPartial<PriceScaleOptions> = {
  scaleMargins: { top: 0.02, bottom: 0.3 },
  autoScale: true,
  mode: PriceScaleMode.Normal,
  borderVisible: false,
  textColor: colors.textSecondary,
};

/** Volume overlay sits in the bottom ~22% of the candle pane. */
export const volumeOverlayPriceScaleOptions: DeepPartial<PriceScaleOptions> = {
  scaleMargins: { top: 0.78, bottom: 0 },
  borderVisible: false,
};

/**
 * 40% alpha (`66`) on the volume bars — pump.fun-style: visibly less
 * saturated than the candles so they recede instead of competing.
 */
export const VOLUME_BUY_COLOR = `${colors.success}66`;
export const VOLUME_SELL_COLOR = `${colors.danger}66`;

/**
 * Hover-state candle colors: same hue as the body fill, brightness
 * bumped so a hovered candle reads as a subtle glow rather than a
 * full color swap. Applied via per-bar override on subscribeCrosshairMove.
 */
export const HIGHLIGHT_UP_COLOR = '#7FFFAA';
export const HIGHLIGHT_DOWN_COLOR = '#FF9999';

/**
 * Resolve `--font-mono` (set by next/font/google in
 * apps/web/src/app/layout.tsx) down to the actual family the canvas
 * needs. Falls back to the literal token when the variable isn't
 * readable (SSR, early render before CSS loads).
 */
export function resolveMonoFontFamily(): string {
  if (typeof window === 'undefined') return typography.mono;
  const value = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
  if (!value) return typography.mono;
  return `${value}, ${typography.mono}, ui-monospace, monospace`;
}

/**
 * Per-stock watermark. Faint on purpose — it should be felt, not seen.
 * Bumping past 0.06 alpha starts competing with the candles.
 */
export function watermarkOptions(ticker: string): DeepPartial<TextWatermarkOptions> {
  return {
    visible: true,
    horzAlign: 'center',
    vertAlign: 'center',
    lines: [
      {
        text: `$${ticker}`,
        color: 'rgba(196, 255, 0, 0.04)',
        fontSize: 80,
        fontFamily: typography.display,
        fontStyle: 'bold',
      },
    ],
  };
}
