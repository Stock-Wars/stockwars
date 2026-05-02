/**
 * Two chart primitives reused by the waitlist surfaces:
 *   - <CandleChart>: real OHLC candlesticks, green/red bodies + wicks.
 *     Used in the hero (the big "see the product" visual).
 *   - <LineChart>: lime-stroke trending line with a soft underglow
 *     and a pulsing tip dot. Used in the small proof-section card.
 *
 * Both use `preserveAspectRatio="none"` so the parent's width/height
 * controls the rendered size; the viewBox is just the coordinate
 * system. Caller styles the wrapper.
 */

export type Candle = { o: number; h: number; l: number; c: number };

export function CandleChart({
  candles,
  className,
}: {
  candles: Candle[];
  className?: string;
}) {
  const W = 400;
  const H = 240;
  const PAD_X = 16;
  const PAD_Y = 16;
  const innerW = W - PAD_X * 2;
  const innerH = H - PAD_Y * 2;
  const slot = innerW / candles.length;
  const wickGap = 0.22;
  const bodyW = slot * (1 - wickGap * 2);
  const allPrices = candles.flatMap((c) => [c.o, c.h, c.l, c.c]);
  const min = Math.min(...allPrices);
  const max = Math.max(...allPrices);
  const range = max - min || 1;
  const yFor = (price: number) => PAD_Y + (1 - (price - min) / range) * innerH;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
    >
      {candles.map((c, i) => {
        const x = PAD_X + slot * i + slot / 2;
        const isUp = c.c >= c.o;
        const color = isUp ? '#34D399' : '#F87171';
        const yOpen = yFor(c.o);
        const yClose = yFor(c.c);
        const yHigh = yFor(c.h);
        const yLow = yFor(c.l);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyHeight = Math.max(1, Math.abs(yClose - yOpen));
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: static data, index is stable
          <g key={i}>
            <line x1={x} x2={x} y1={yHigh} y2={yLow} stroke={color} strokeWidth="1.2" />
            <rect x={x - bodyW / 2} y={bodyTop} width={bodyW} height={bodyHeight} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

export function LineChart({
  points,
  className,
  withFill = true,
  withTipDot = true,
}: {
  points: number[];
  className?: string;
  /** Adds the lime gradient under the line. Disable for tight cards. */
  withFill?: boolean;
  /** Adds the pulsing dot at the most recent point. Disable for static cards. */
  withTipDot?: boolean;
}) {
  const W = 400;
  const H = 240;
  const stepX = W / (points.length - 1);
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min || 1;
  const path = points
    .map((v, i) => {
      const x = i * stepX;
      const y = H - ((v - min) / range) * (H - 32) - 16;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');
  const lastValue = points[points.length - 1] ?? max;
  const lastY = H - ((lastValue - min) / range) * (H - 32) - 16;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
    >
      {withFill ? (
        <>
          <defs>
            <linearGradient id="waitlist-spark-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#C4FF00" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#C4FF00" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${path} L ${W} ${H} L 0 ${H} Z`} fill="url(#waitlist-spark-fill)" />
        </>
      ) : null}
      <path d={path} fill="none" stroke="#C4FF00" strokeWidth="2.5" strokeLinejoin="round" />
      {withTipDot ? (
        <circle cx={W} cy={lastY} r="5" fill="#C4FF00">
          <animate attributeName="r" values="4;7;4" dur="2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="1;0.5;1" dur="2s" repeatCount="indefinite" />
        </circle>
      ) : null}
    </svg>
  );
}
