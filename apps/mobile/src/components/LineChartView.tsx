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
  style?: ViewStyle;
};

/**
 * Line-chart view of candle closes — same data source as the
 * candlestick view, just rendered as a path with a gradient
 * fill underneath. Stroke color picks green/red from the
 * close-vs-open of the LAST candle so the entire chart reads
 * as "up" or "down" overall.
 */
export function LineChartView({ candles, width, height, style }: Props) {
  const { strokePath, fillPath, stroke } = useMemo(() => {
    if (candles.length === 0) {
      return { strokePath: '', fillPath: '', stroke: colors.primary };
    }
    const closes = candles.map((c) => c.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || max || 1;
    const padTop = height * 0.08;
    const padBottom = height * 0.08;
    const innerH = height - padTop - padBottom;
    const xStep = candles.length > 1 ? width / (candles.length - 1) : 0;
    const points = candles.map((c, i) => {
      const x = i * xStep;
      const y = padTop + innerH - ((c.close - min) / range) * innerH;
      return [x, y] as const;
    });
    const strokeP = points
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
      .join(' ');
    const fillP = `${strokeP} L ${width.toFixed(2)} ${height} L 0 ${height} Z`;
    // Overall trend: first → last close. Same logic the change
    // badge uses, in spirit.
    const first = closes[0] ?? 0;
    const last = closes[closes.length - 1] ?? 0;
    const trendStroke = last >= first ? colors.success : colors.danger;
    return { strokePath: strokeP, fillPath: fillP, stroke: trendStroke };
  }, [candles, width, height]);

  if (candles.length === 0) {
    return <View style={[{ width, height }, style]} />;
  }

  const gradientId = `line-grad-${stroke.replace('#', '')}`;
  return (
    <View style={[{ width, height }, style]}>
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={stroke} stopOpacity={0.32} />
            <Stop offset="100%" stopColor={stroke} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path d={fillPath} fill={`url(#${gradientId})`} stroke="none" />
        <Path
          d={strokePath}
          stroke={stroke}
          strokeWidth={2.5}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

/** Re-export so callers don't have to dig into the chart family. */
export { withAlpha };
