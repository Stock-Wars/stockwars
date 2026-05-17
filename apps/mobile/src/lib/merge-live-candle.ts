import type { Candle } from '@stockwars/api-client';
import type { StockUpdatePayload } from './socket';

/**
 * Fold a `stock:updated` socket payload into an existing candle
 * array. Either:
 *
 *   - Updates the most-recent candle in place when the trade falls
 *     inside its bucket window (close = trade price, high/low
 *     widen if the trade crossed them, volume bumps by the trade's
 *     cash amount).
 *   - Appends a brand-new candle when the trade lands in a fresh
 *     bucket. The new candle's `open` is the previous candle's
 *     close, so the chart line stays continuous.
 *
 * `bucketSeconds` is the bucket size the server used for the
 * priceHistory response — surfaced via PriceHistoryResponse so the
 * client knows how to bucket live trades. Without it we'd be
 * guessing which window the trade belongs in.
 *
 * Returns the new candles array (or the input unchanged if the
 * payload doesn't apply). The function is pure — no mutation of
 * the input array, safe to call from a setState updater.
 */
export function mergeLiveCandle(
  candles: Candle[],
  bucketSeconds: number,
  payload: StockUpdatePayload,
): Candle[] {
  if (bucketSeconds <= 0) return candles;
  const tradeTimeMs = Date.parse(payload.latestTrade.timestamp);
  if (!Number.isFinite(tradeTimeMs)) return candles;
  // Convert wire-format integer cents → dollars (the chart's unit).
  const priceCents = Number(payload.priceCents);
  if (!Number.isFinite(priceCents)) return candles;
  const priceDollars = priceCents / 100;
  // Bucket math: floor the trade's unix-seconds to the bucket
  // boundary so trades within the same window all map to the same
  // bucket-start time.
  const tradeSec = Math.floor(tradeTimeMs / 1000);
  const bucketStart = Math.floor(tradeSec / bucketSeconds) * bucketSeconds;
  // Latest trade's cash value, in dollars, bumps the bucket's
  // volume metric.
  const tradeVolume = Number(payload.latestTrade.totalCents) / 100;

  const last = candles.length > 0 ? candles[candles.length - 1] : null;
  if (last && last.time === bucketStart) {
    // Inside the live bucket — extend the candle.
    const next: Candle = {
      ...last,
      close: priceDollars,
      high: Math.max(last.high, priceDollars),
      low: Math.min(last.low, priceDollars),
      volume: last.volume + tradeVolume,
    };
    return [...candles.slice(0, -1), next];
  }
  // New bucket — append. Open = previous close so the chart stays
  // visually continuous.
  const openPrice = last ? last.close : priceDollars;
  const fresh: Candle = {
    time: bucketStart,
    open: openPrice,
    high: Math.max(openPrice, priceDollars),
    low: Math.min(openPrice, priceDollars),
    close: priceDollars,
    volume: tradeVolume,
  };
  return [...candles, fresh];
}
