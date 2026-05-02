import type { Candle, ChartRange } from '@stockwars/api-client';

export type ChartBucketConfig = {
  bucketSeconds: number;
};

/**
 * Bucket size per chart range. Mirrors the server-side config in
 * apps/api/src/routes/stocks.ts so live-update buckets line up with what
 * the initial GET /price-history?range=… returned.
 */
export const BUCKET_FOR_RANGE: Record<ChartRange, ChartBucketConfig> = {
  '1m': { bucketSeconds: 60 },
  '5m': { bucketSeconds: 5 * 60 },
  '15m': { bucketSeconds: 15 * 60 },
  '1h': { bucketSeconds: 60 * 60 },
  '4h': { bucketSeconds: 4 * 60 * 60 },
  '1d': { bucketSeconds: 24 * 60 * 60 },
  // ALL uses adaptive bucketing on the server; this constant is just a
  // reasonable fallback before the first fetch resolves. The chart
  // tracks the server-reported `bucketSeconds` per response in a ref.
  all: { bucketSeconds: 60 },
};

export function bucketStart(unixSeconds: number, bucketSeconds: number): number {
  return Math.floor(unixSeconds / bucketSeconds) * bucketSeconds;
}

/**
 * Apply a single live trade to the candle series. Either updates the
 * latest candle in place (when the trade falls into the same bucket) or
 * starts a new candle whose open is the previous close — same convention
 * the server uses when bucketing PriceHistory rows.
 *
 * Returns the new candle to feed to `series.update()` PLUS the updated
 * cache so the caller can keep tracking the latest candle locally.
 */
export function nextCandleForTrade(
  lastCandle: Candle | null,
  tradeUnixSeconds: number,
  newPrice: number,
  bucketSeconds: number,
): Candle {
  const start = bucketStart(tradeUnixSeconds, bucketSeconds);
  if (lastCandle && lastCandle.time === start) {
    return {
      time: start,
      open: lastCandle.open,
      high: Math.max(lastCandle.high, newPrice),
      low: Math.min(lastCandle.low, newPrice),
      close: newPrice,
      // Caller overwrites volume with the live-update math; we carry
      // the prior value through so the candle stays internally
      // consistent if no override comes.
      volume: lastCandle.volume,
    };
  }
  // New bucket. Open at the previous bucket's close so the candle chain
  // stays continuous; if there's no prior candle (chart just loaded with
  // no history yet), open == close == newPrice.
  const open = lastCandle ? lastCandle.close : newPrice;
  return {
    time: start,
    open,
    high: Math.max(open, newPrice),
    low: Math.min(open, newPrice),
    close: newPrice,
    volume: 0,
  };
}
