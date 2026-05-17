import type { Candle } from '@stockwars/api-client';
import { useMemo } from 'react';
import { View, type ViewStyle } from 'react-native';
import Svg, { G, Line, Rect } from 'react-native-svg';
import { withAlpha } from '../lib/colors';
import { colors } from '../lib/theme';

type Props = {
  candles: Candle[];
  width: number;
  height: number;
  style?: ViewStyle;
};

/**
 * Candlestick chart. Same OHLC shape the web's lightweight-charts
 * renders — green body when close ≥ open (bullish), red body when
 * close < open (bearish), thin wick spanning low → high, body
 * spanning open ↔ close. Y-axis auto-scales to the full range of
 * the visible window with a small top/bottom padding so the candle
 * ends don't kiss the SVG edges.
 *
 * No interactivity (no crosshair / scrubbing) — that's polish for a
 * later phase. The web uses `lightweight-charts` which would drag in
 * a hefty native binding on mobile; hand-rolled svg keeps the chart
 * crisp at every size and locks the brand colors to design-tokens.
 */
export function CandlestickChart({ candles, width, height, style }: Props) {
  const { rects, wicks, gridLines } = useMemo(() => {
    if (candles.length === 0) {
      return { rects: [], wicks: [], gridLines: [] };
    }
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const c of candles) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
    }
    const range = max - min || max || 1;
    const padTop = height * 0.06;
    const padBottom = height * 0.06;
    const innerH = height - padTop - padBottom;
    const yFor = (price: number) => padTop + innerH - ((price - min) / range) * innerH;

    // Candle layout: fixed 2px inter-candle gap, body width adapts
    // to fill the chart but caps at 16px so a 4-candle chart doesn't
    // render four 80px monoliths separated by huge empty slots
    // (previous slot-based layout collapsed at low candle counts).
    // Cluster is centered horizontally, so sparse-data charts read
    // as "a few candles in the middle" rather than "candles in the
    // top-left, void everywhere else."
    const gap = 2;
    const filledW =
      candles.length > 0 ? (width - (candles.length - 1) * gap) / candles.length : width;
    const candleW = Math.max(3, Math.min(16, filledW));
    const wickW = Math.max(1.5, candleW * 0.18);
    const stride = candleW + gap;
    const usedWidth = candles.length * stride - gap;
    const startX = (width - usedWidth) / 2;

    const rectsList = candles.map((c, i) => {
      const cx = startX + i * stride + candleW / 2;
      const bullish = c.close >= c.open;
      const top = yFor(Math.max(c.open, c.close));
      const bottom = yFor(Math.min(c.open, c.close));
      const h = Math.max(1, bottom - top); // never zero-height (doji)
      return {
        key: `${c.time}`,
        x: cx - candleW / 2,
        y: top,
        w: candleW,
        h,
        fill: bullish ? colors.success : colors.danger,
      };
    });

    const wicksList = candles.map((c, i) => {
      const cx = startX + i * stride + candleW / 2;
      const bullish = c.close >= c.open;
      return {
        key: `${c.time}`,
        x: cx - wickW / 2,
        y: yFor(c.high),
        w: wickW,
        h: Math.max(1, yFor(c.low) - yFor(c.high)),
        fill: bullish ? colors.success : colors.danger,
      };
    });

    // Three soft horizontal grid lines (top / mid / bottom) so the
    // eye can read absolute levels without an axis label.
    const gridLinesList = [0.2, 0.5, 0.8].map((pct) => ({
      key: `grid-${pct}`,
      y1: padTop + innerH * pct,
      y2: padTop + innerH * pct,
    }));

    return { rects: rectsList, wicks: wicksList, gridLines: gridLinesList };
  }, [candles, width, height]);

  if (candles.length === 0) {
    return <View style={[{ width, height }, style]} />;
  }

  return (
    <View style={[{ width, height }, style]}>
      <Svg width={width} height={height}>
        {/* faint horizontal grid */}
        <G>
          {gridLines.map((l) => (
            <Line
              key={l.key}
              x1={0}
              y1={l.y1}
              x2={width}
              y2={l.y2}
              stroke={withAlpha(colors.border, 0.8)}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
          ))}
        </G>
        {/* wicks rendered first so candle bodies sit on top */}
        <G>
          {wicks.map((w) => (
            <Rect
              key={`w-${w.key}`}
              x={w.x}
              y={w.y}
              width={w.w}
              height={w.h}
              fill={w.fill}
              rx={0}
            />
          ))}
        </G>
        <G>
          {rects.map((r) => (
            <Rect
              key={`b-${r.key}`}
              x={r.x}
              y={r.y}
              width={r.w}
              height={r.h}
              fill={r.fill}
              rx={1}
            />
          ))}
        </G>
      </Svg>
    </View>
  );
}
