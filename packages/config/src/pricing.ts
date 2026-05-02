// AMM bonding curve math. Pure functions — no DB, no I/O.
//
// Curve: y = TOTAL_SUPPLY - (TOTAL_SUPPLY * R) / (R + x)
//   where x = cumulative cashIn (cents), y = total shares outstanding,
//   R = VIRTUAL_RESERVE_CENTS.
//
// Invariants:
//   - All math is BigInt. No floats anywhere on the hot path.
//   - Integer division rounds toward zero by default; we use `ceilDiv` where
//     we need to round in the protocol's favor (more cash needed on buy,
//     fewer shares delivered, less cash returned on sell).
//   - The curve approaches but never reaches TOTAL_SUPPLY: at any finite x,
//     y < TOTAL_SUPPLY.
//
// See `__tests__/pricing.test.ts` for the property-style tests that pin
// these invariants.

import { LISTING_THRESHOLD_CENTS, TOTAL_SUPPLY, VIRTUAL_RESERVE_CENTS } from './constants';

const NUM = TOTAL_SUPPLY * VIRTUAL_RESERVE_CENTS;

function ceilDiv(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new Error('ceilDiv: divisor must be positive');
  return (a + b - 1n) / b;
}

/**
 * Given the curve state, return the number of shares a buyer receives for
 * spending `cashIn` cents (post-fee). Always rounds DOWN — buyers get the
 * smaller of the two adjacent integers so we never over-deliver shares.
 */
export function sharesForCash(
  currentCashIn: bigint,
  currentSharesOut: bigint,
  cashIn: bigint,
): bigint {
  if (cashIn <= 0n) return 0n;
  const newX = currentCashIn + cashIn;
  // Round the curve "remaining" UP → resulting newY is rounded DOWN.
  const remainingFromCurve = ceilDiv(NUM, VIRTUAL_RESERVE_CENTS + newX);
  const newY = TOTAL_SUPPLY - remainingFromCurve;
  if (newY <= currentSharesOut) return 0n;
  return newY - currentSharesOut;
}

/**
 * Cash returned for selling `shares` shares back to the curve.
 * Always rounds DOWN — protocol keeps the dust.
 *
 * Defensive clamp: requesting `shares > currentSharesOut` was previously
 * a hard throw. In practice that input is always upstream-bounded by the
 * caller (a user can't own more shares than exist), but BigInt rounding
 * + race-condition reads on the way in have on rare occasions produced
 * `shares = currentSharesOut + 1n`, which then bricks the entire sell
 * flow. We now clamp to `currentSharesOut` and log a warning so the
 * upstream drift is visible and fixable, but the sell still goes through.
 * The full-liquidation case (`shares === currentSharesOut`) is exact and
 * not a clamp.
 */
export function cashForShares(
  currentCashIn: bigint,
  currentSharesOut: bigint,
  shares: bigint,
): bigint {
  if (shares <= 0n) return 0n;
  let effectiveShares = shares;
  if (effectiveShares > currentSharesOut) {
    // eslint-disable-next-line no-console
    console.warn(
      '[cashForShares] clamping shares > currentSharesOut',
      'requested:',
      shares.toString(),
      'outstanding:',
      currentSharesOut.toString(),
    );
    effectiveShares = currentSharesOut;
  }
  const newY = currentSharesOut - effectiveShares;
  // newX is the curve's required cashIn after the sell. Round UP so cash
  // returned (currentCashIn - newX) rounds DOWN.
  const newX = ceilDiv(NUM, TOTAL_SUPPLY - newY) - VIRTUAL_RESERVE_CENTS;
  if (newX >= currentCashIn) return 0n;
  return currentCashIn - newX;
}

/**
 * Cash a buyer must pay to receive exactly `shares` more shares (the
 * "buy by shares" mode). Always rounds UP — buyer pays the dust.
 */
export function cashForBuyShares(
  currentCashIn: bigint,
  currentSharesOut: bigint,
  shares: bigint,
): bigint {
  if (shares <= 0n) return 0n;
  const newY = currentSharesOut + shares;
  if (newY >= TOTAL_SUPPLY) {
    throw new Error('cashForBuyShares: cannot buy beyond total supply');
  }
  const newX = ceilDiv(NUM, TOTAL_SUPPLY - newY) - VIRTUAL_RESERVE_CENTS;
  if (newX <= currentCashIn) return 0n;
  return newX - currentCashIn;
}

/**
 * Spot price in centi-cents per share (1 unit = $0.0001 = 1/100 of a cent).
 *
 * The integer-cents `priceCents` collapses sub-penny moves — at low cashIn
 * the spot price is ~3.3¢ and ceiling to 4¢ makes the chart look frozen.
 * This is the version the UI should display via `formatPrice`. Trade rows
 * and PriceHistory still store integer cents — we don't migrate those here.
 */
export function priceCentiCents(currentCashIn: bigint, _currentSharesOut: bigint): bigint {
  const xPlusR = VIRTUAL_RESERVE_CENTS + currentCashIn;
  return ceilDiv(xPlusR * xPlusR * 100n, NUM);
}

/**
 * Spot price at the current state, in cents per share.
 *
 * This is the theoretical instantaneous derivative dx/dy = (R+x)² / (T·R),
 * NOT `cashForBuyShares(..., 1n)`. Single-share buys at low cashIn have
 * nasty rounding artifacts (a 1-cent ceil dominates a 3-cent true price)
 * which would make the displayed price wobble down before climbing again.
 * The derivative is rounding-stable and monotonically increasing in x.
 *
 * `currentSharesOut` is part of the signature for API symmetry; the curve
 * is fully determined by x alone so we don't read it.
 */
export function priceCents(currentCashIn: bigint, _currentSharesOut: bigint): bigint {
  const xPlusR = VIRTUAL_RESERVE_CENTS + currentCashIn;
  return ceilDiv(xPlusR * xPlusR, NUM);
}

/**
 * Fully-diluted market cap, in cents.
 *
 * Computed directly from the curve as `(R+x)² / R` rather than as
 * `priceCents × TOTAL_SUPPLY`. The latter compounds the per-share rounding
 * error: at low cashIn the spot price is sub-penny, so rounding it up to 1¢
 * before multiplying by 1M shares overstates FDV by orders of magnitude
 * (e.g. real $33.1k FDV displayed as $40k). Deriving FDV directly preserves
 * sub-penny precision.
 *
 * `currentSharesOut` is part of the signature for API symmetry; the curve
 * is fully determined by x alone.
 */
export function marketCapCents(currentCashIn: bigint, _currentSharesOut: bigint): bigint {
  const xPlusR = VIRTUAL_RESERVE_CENTS + currentCashIn;
  return ceilDiv(xPlusR * xPlusR, VIRTUAL_RESERVE_CENTS);
}

/**
 * Listing progress as a percentage 0..100. Hits 100 once cashIn crosses
 * LISTING_THRESHOLD_CENTS — at which point the stock graduates and gets
 * the LISTED status server-side.
 */
export function listingProgressPct(currentCashIn: bigint): number {
  if (currentCashIn <= 0n) return 0;
  if (currentCashIn >= LISTING_THRESHOLD_CENTS) return 100;
  // bps then /100 → two decimal places of resolution, plenty for a progress bar.
  return Number((currentCashIn * 10_000n) / LISTING_THRESHOLD_CENTS) / 100;
}

/** Has the stock crossed the listing threshold? */
export function isListed(currentCashIn: bigint): boolean {
  return currentCashIn >= LISTING_THRESHOLD_CENTS;
}
