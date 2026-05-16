import Svg, { G, Line, Rect } from 'react-native-svg';
import { colors } from '../lib/theme';

type Props = {
  size?: number;
};

/**
 * Stock Wars brand mark — port of apps/web/public/logo/stockwars-mark.svg.
 *
 * Two crossed candlestick shapes at ±30°: lime fill (bullish) on
 * top-left, red outline (bearish) on top-right. Renders as react-
 * native-svg so it scales crisp at every density. Colors are pulled
 * from design-tokens via theme.ts to keep the brand pair in lockstep
 * with the web build — if the lime ever shifts there, it shifts here.
 */
export function Logo({ size = 32 }: Props) {
  const lime = colors.primary;
  const red = colors.danger;
  return (
    <Svg width={size} height={size} viewBox="0 0 512 512">
      <G translateX={256} translateY={256}>
        <G rotation={-30} originX={0} originY={0}>
          <Line
            x1="0"
            y1="-180"
            x2="0"
            y2="180"
            stroke={lime}
            strokeWidth={22}
            strokeLinecap="round"
          />
          <Rect x="-54" y="-120" width={108} height={240} rx={12} fill={lime} />
        </G>
        <G rotation={30} originX={0} originY={0}>
          <Line
            x1="0"
            y1="-180"
            x2="0"
            y2="-120"
            stroke={red}
            strokeWidth={22}
            strokeLinecap="round"
          />
          <Line
            x1="0"
            y1="120"
            x2="0"
            y2="180"
            stroke={red}
            strokeWidth={22}
            strokeLinecap="round"
          />
          <Rect
            x="-54"
            y="-120"
            width={108}
            height={240}
            rx={12}
            fill="none"
            stroke={red}
            strokeWidth={22}
          />
        </G>
      </G>
    </Svg>
  );
}
