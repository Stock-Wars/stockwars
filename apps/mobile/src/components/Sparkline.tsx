import type { Candle } from '@stockwars/api-client';
import { useMemo } from 'react';
import { View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { withAlpha } from '../lib/colors';
import { colors } from '../lib/theme';

type Props = {
  candles: Candle[];
  width: number;
  height: number;
  /** Override the stroke color (lime by default, swap to red for
   *  pure-loss windows). Pass an exact brand hex so the gradient
   *  match-up is correct. */
  strokeColor?: string;
  style?: ViewStyle;
};

/**
 * Lightweight sparkline. Renders a single SVG path through the
 * candle closes plus a translucent area fill underneath. No
 * interactivity yet (no crosshair / tooltip) — Phase 2 ships the
 * visual; Phase 4 polish can layer on gesture handling.
 *
 * Chose hand-rolled SVG over react-native-wagmi-charts because
 * wagmi-charts brings in three large peer deps (redash, haptic-
 * feedback, reanimated worklets) for a feature surface we don't
 * need yet — and the candle closes feed straight into a Path which
 * gives us full brand control over stroke + gradient.
 */
export function Sparkline({ candles, width, height, strokeColor = colors.primary, style }: Props) {
  const { strokePath, fillPath } = useMemo(() => {
    if (candles.length === 0) {
      return { strokePath: '', fillPath: '' };
    }
    const closes = candles.map((c) => c.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || 1;
    // Reserve a 2px top/bottom padding so the stroke isn't clipped
    // by the SVG viewBox edges.
    const pad = 2;
    const innerH = height - pad * 2;
    const innerW = width;
    const xStep = candles.length > 1 ? innerW / (candles.length - 1) : 0;
    const points = candles.map((c, i) => {
      const x = i * xStep;
      const y = pad + innerH - ((c.close - min) / range) * innerH;
      return [x, y] as const;
    });
    const strokePath = points
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    const fillPath = `${strokePath} L ${innerW.toFixed(2)} ${height} L 0 ${height} Z`;
    return { strokePath, fillPath };
  }, [candles, width, height]);

  if (candles.length === 0) {
    return <View style={[{ width, height }, style]} />;
  }
  const gradientId = `spark-grad-${strokeColor.replace('#', '')}`;
  return (
    <View style={[{ width, height }, style]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
            <Stop offset="100%" stopColor={strokeColor} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={fillPath} fill={`url(#${gradientId})`} stroke="none" />
        <Path
          d={strokePath}
          stroke={strokeColor}
          strokeWidth={2}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

/** Compact empty-state version when we know we'll never get candles. */
export function SparklineEmpty({ width, height }: { width: number; height: number }) {
  return (
    <View
      style={{
        width,
        height,
        backgroundColor: withAlpha(colors.border, 0.4),
        borderRadius: 8,
      }}
    />
  );
}
