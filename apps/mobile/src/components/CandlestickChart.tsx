import { Canvas, DashPathEffect, Group, Line, Rect, vec } from '@shopify/react-native-skia';
import type { Candle } from '@stockwars/api-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { withAlpha } from '../lib/colors';
import { colors } from '../lib/theme';

type Props = {
  candles: Candle[];
  width: number;
  height: number;
  style?: ViewStyle;
};

/**
 * Lower bound on visible candles so the user can't pinch into a
 * single-candle view that loses all surrounding context.
 */
const MIN_VISIBLE = 8;

/**
 * Upper bound on visible candles. With 1m granularity over a long
 * window the raw series can be 1000+ candles wide; rendering them
 * all in a 375 px chart squeezes each candle to sub-pixel width
 * and the eye loses every wick. Cap the initial view at 60 (~ one
 * trading hour at 1m) and let the user pan back through history
 * with the existing drag gesture.
 */
const MAX_VISIBLE = 60;

/**
 * Candlestick chart rendered via `@shopify/react-native-skia`.
 *
 * Skia draws on the UI thread through the native canvas, which is
 * an order of magnitude faster than re-mounting hundreds of
 * `react-native-svg` `<Rect>` nodes on each gesture frame. Pinch +
 * pan use `react-native-gesture-handler` worklets and commit back
 * to React state with `runOnJS` so the visible slice re-renders
 * smoothly under the user's finger.
 *
 * Window invariants:
 *   - `visible` is clamped to `[MIN_VISIBLE, min(MAX_VISIBLE, totalCandles)]`
 *     so neither pinching in too far nor a noisy high-density series
 *     drops the chart into unreadable territory.
 *   - The window is right-anchored on first mount and on range
 *     switches, so the LATEST candle is always on screen — that's
 *     the one users want to scrub on.
 */
export function CandlestickChart({ candles, width, height, style }: Props) {
  const initialVisible = useMemo(() => clampVisible(MAX_VISIBLE, candles.length), [candles.length]);
  const [visible, setVisible] = useState<number>(initialVisible);
  const [offset, setOffset] = useState<number>(() => Math.max(0, candles.length - initialVisible));

  // Reset the window whenever the underlying series changes (range
  // switch, refresh). Without this a 1d→1m flip leaves us looking
  // at a tiny stale slice of the new array.
  const totalCandles = candles.length;
  useEffect(() => {
    const v = clampVisible(MAX_VISIBLE, totalCandles);
    setVisible(v);
    setOffset(Math.max(0, totalCandles - v));
  }, [totalCandles]);

  const slice = useMemo(() => {
    if (candles.length === 0) return [] as Candle[];
    const v = Math.min(Math.max(MIN_VISIBLE, visible), candles.length);
    const o = Math.min(Math.max(0, offset), candles.length - v);
    return candles.slice(o, o + v);
  }, [candles, visible, offset]);

  // Gesture baselines — captured at onBegin so the math is anchored
  // to the gesture's starting point. Without baselines every
  // onUpdate frame compounds on the previous frame's state and the
  // pinch/pan runs away.
  const baselineVisible = useRef(visible);
  const baselineOffset = useRef(offset);

  const gestures = useMemo(() => {
    const pinch = Gesture.Pinch()
      .onBegin(() => {
        baselineVisible.current = visible;
        baselineOffset.current = offset;
      })
      .onUpdate((e) => {
        const next = Math.round(baselineVisible.current / Math.max(0.1, e.scale));
        const cappedMax = Math.min(MAX_VISIBLE, totalCandles);
        const clamped = Math.min(Math.max(MIN_VISIBLE, next), cappedMax);
        // Anchor the zoom on the RIGHT edge of the current window so
        // pinching in dives into the latest candles instead of
        // collapsing toward the middle of the viewport. Right edge
        // (in array indices) = baselineOffset + baselineVisible;
        // hold that fixed and back-compute the new offset.
        const rightEdge = baselineOffset.current + baselineVisible.current;
        const candidateOffset = rightEdge - clamped;
        const clampedOffset = Math.max(0, Math.min(totalCandles - clamped, candidateOffset));
        runOnJS(setVisible)(clamped);
        runOnJS(setOffset)(clampedOffset);
      });

    const pan = Gesture.Pan()
      .minDistance(4)
      .activeOffsetX([-6, 6])
      .failOffsetY([-12, 12])
      .onBegin(() => {
        baselineVisible.current = visible;
        baselineOffset.current = offset;
      })
      .onUpdate((e) => {
        const v = baselineVisible.current;
        const candleWidth = width / Math.max(1, v);
        // Drag-right reveals older candles → offset decreases.
        const candlesMoved = -e.translationX / Math.max(1, candleWidth);
        const next = Math.round(baselineOffset.current + candlesMoved);
        const max = Math.max(0, totalCandles - v);
        runOnJS(setOffset)(Math.min(Math.max(0, next), max));
      });

    return Gesture.Simultaneous(pinch, pan);
  }, [visible, offset, totalCandles, width]);

  const layout = useMemo(() => {
    if (slice.length === 0) {
      return { rects: [], wicks: [], gridYs: [] };
    }
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const c of slice) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
    }
    const range = max - min || max || 1;
    const padTop = height * 0.06;
    const padBottom = height * 0.06;
    const innerH = height - padTop - padBottom;
    const yFor = (price: number) => padTop + innerH - ((price - min) / range) * innerH;

    // Per-candle width. With MAX_VISIBLE capping the slice at 60
    // there's always room for at least ~4-5 px per candle, so the
    // lower bound is mostly a defense-in-depth check rather than a
    // realistic clamp.
    const targetGap = slice.length > 40 ? 1 : 2;
    const denom = Math.max(1, slice.length);
    const filledW = (width - (slice.length - 1) * targetGap) / denom;
    const candleW = Math.max(2, Math.min(16, filledW));
    const wickW = Math.max(1, candleW * 0.2);
    const stride = candleW + targetGap;
    const usedWidth = slice.length * stride - targetGap;
    const rightInset = 2;
    // Right-anchor when the cluster fills the viewport so the
    // latest candle stays pinned to the right edge.
    const startX =
      usedWidth >= width - rightInset ? width - usedWidth - rightInset : (width - usedWidth) / 2;

    type Bar = { key: string; x: number; y: number; w: number; h: number; fill: string };
    const rects: Bar[] = [];
    const wicks: Bar[] = [];

    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const cx = startX + i * stride + candleW / 2;
      const bullish = c.close >= c.open;
      const fill = bullish ? colors.success : colors.danger;
      const top = yFor(Math.max(c.open, c.close));
      const bottom = yFor(Math.min(c.open, c.close));
      const key = String(c.time);
      rects.push({
        key,
        x: cx - candleW / 2,
        y: top,
        w: candleW,
        h: Math.max(1, bottom - top),
        fill,
      });
      wicks.push({
        key,
        x: cx - wickW / 2,
        y: yFor(c.high),
        w: wickW,
        h: Math.max(1, yFor(c.low) - yFor(c.high)),
        fill,
      });
    }

    const gridYs = [0.2, 0.5, 0.8].map((pct) => ({
      key: `grid-${pct}`,
      y: padTop + innerH * pct,
    }));

    return { rects, wicks, gridYs };
  }, [slice, width, height]);

  if (candles.length === 0) {
    return <View style={[{ width, height }, style]} />;
  }

  const gridColor = withAlpha(colors.border, 0.8);

  return (
    <GestureDetector gesture={gestures}>
      {/* `collapsable={false}` + an explicit (transparent) background
          ensure the gesture handler always wins hit testing on Android.
          Without these a bare wrapping View can be flattened away and
          the GestureDetector receives no touches. */}
      <View style={[{ width, height, backgroundColor: 'transparent' }, style]} collapsable={false}>
        <Canvas style={{ width, height }}>
          <Group>
            {layout.gridYs.map((g) => (
              <Line
                key={g.key}
                p1={vec(0, g.y)}
                p2={vec(width, g.y)}
                color={gridColor}
                strokeWidth={1}
              >
                <DashPathEffect intervals={[3, 4]} />
              </Line>
            ))}
          </Group>
          <Group>
            {layout.wicks.map((w) => (
              <Rect key={`w-${w.key}`} x={w.x} y={w.y} width={w.w} height={w.h} color={w.fill} />
            ))}
          </Group>
          <Group>
            {layout.rects.map((r) => (
              <Rect key={`b-${r.key}`} x={r.x} y={r.y} width={r.w} height={r.h} color={r.fill} />
            ))}
          </Group>
        </Canvas>
      </View>
    </GestureDetector>
  );
}

function clampVisible(target: number, total: number) {
  if (total <= 0) return MIN_VISIBLE;
  return Math.min(Math.max(MIN_VISIBLE, target), total);
}
