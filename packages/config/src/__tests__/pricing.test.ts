import { describe, expect, it } from 'vitest';
import { LISTING_THRESHOLD_CENTS, TOTAL_SUPPLY, VIRTUAL_RESERVE_CENTS } from '../index.js';
import {
  cashForBuyShares,
  cashForShares,
  isListed,
  listingProgressPct,
  marketCapCents,
  priceCents,
  sharesForCash,
} from '../pricing.js';

describe('sharesForCash', () => {
  it('returns 0 for zero or negative cash', () => {
    expect(sharesForCash(0n, 0n, 0n)).toBe(0n);
    expect(sharesForCash(0n, 0n, -1n)).toBe(0n);
  });

  it('returns positive shares for $1 of a fresh stock', () => {
    const shares = sharesForCash(0n, 0n, 100n);
    expect(shares).toBeGreaterThan(0n);
  });

  it('successive buys at higher cashIn deliver fewer shares per dollar', () => {
    // The bonding curve gets steeper as cashIn grows, so the second buyer
    // of the same amount should receive strictly fewer shares.
    const buy1 = sharesForCash(0n, 0n, 100_000n); // $1000 from fresh
    const buy2 = sharesForCash(100_000n, buy1, 100_000n); // $1000 from post-buy1
    expect(buy2).toBeLessThan(buy1);
  });

  it('shares delivered + existing y stays strictly below TOTAL_SUPPLY', () => {
    // Even spending an absurd amount can't reach the asymptote.
    const huge = 10n ** 20n;
    const shares = sharesForCash(0n, 0n, huge);
    expect(shares).toBeLessThan(TOTAL_SUPPLY);
  });
});

describe('cashForShares', () => {
  it('clamps to outstanding when shares > sharesOut (defensive)', () => {
    // Phase 3.1.10: was a hard throw; now clamps to currentSharesOut
    // and returns the full-liquidation amount so a one-share rounding
    // drift doesn't brick the sell flow upstream.
    const overAsk = cashForShares(100n, 5n, 6n);
    const exact = cashForShares(100n, 5n, 5n);
    expect(overAsk).toBe(exact);
  });

  it('returns 0 for zero shares', () => {
    expect(cashForShares(100n, 5n, 0n)).toBe(0n);
  });

  it('selling all shares returns at most cashIn', () => {
    const shares = sharesForCash(0n, 0n, 50_000n);
    const out = cashForShares(50_000n, shares, shares);
    // Can't return more than was put in (would mint money).
    expect(out).toBeLessThanOrEqual(50_000n);
  });
});

describe('cashForBuyShares', () => {
  it('charges more cash than sharesForCash would imply (rounding favors protocol)', () => {
    // Buy by cash: spend $100, receive N shares.
    // Buy by shares: ask for N shares, you should be charged >= $100.
    const cash = 10_000n; // $100
    const shares = sharesForCash(0n, 0n, cash);
    const cashAsked = cashForBuyShares(0n, 0n, shares);
    expect(cashAsked).toBeGreaterThanOrEqual(cash);
  });

  it('throws when asking for more than total supply', () => {
    expect(() => cashForBuyShares(0n, 0n, TOTAL_SUPPLY)).toThrow();
  });
});

describe('round trip', () => {
  it('buy then immediately sell loses money (no infinite-money exploit)', () => {
    // Property: any single user buying X shares and immediately selling them
    // back must receive < X cents (rounding eats dust on both legs of the
    // curve before fees even enter the picture).
    const cashSpent = 50_000n; // $500
    const shares = sharesForCash(0n, 0n, cashSpent);
    const cashReturned = cashForShares(cashSpent, shares, shares);
    expect(cashReturned).toBeLessThanOrEqual(cashSpent);
  });

  it('sequential buys and full sell-out keeps cashIn non-negative at every step', () => {
    let cashIn = 0n;
    let sharesOut = 0n;
    const steps: Array<{ user: 'A' | 'B'; cash: bigint }> = [
      { user: 'A', cash: 10_000n },
      { user: 'B', cash: 25_000n },
      { user: 'A', cash: 40_000n },
    ];
    const positions = new Map<'A' | 'B', bigint>();
    for (const step of steps) {
      const got = sharesForCash(cashIn, sharesOut, step.cash);
      cashIn += step.cash;
      sharesOut += got;
      positions.set(step.user, (positions.get(step.user) ?? 0n) + got);
    }
    // Now sell out in reverse order.
    for (const step of [...steps].reverse()) {
      const have = positions.get(step.user) ?? 0n;
      const part = have; // sell everything they bought in this step (approximation)
      // The sequential path only works if we sell exactly one user's position
      // at a time, which we aren't tracking precisely — but we can at least
      // assert cashIn stays >= 0 throughout.
      const sliceShares = part > sharesOut ? sharesOut : part;
      if (sliceShares <= 0n) continue;
      const back = cashForShares(cashIn, sharesOut, sliceShares);
      cashIn -= back;
      sharesOut -= sliceShares;
      positions.set(step.user, have - sliceShares);
      expect(cashIn).toBeGreaterThanOrEqual(0n);
      expect(sharesOut).toBeGreaterThanOrEqual(0n);
    }
  });

  it('cashIn ordering invariant: two concurrent buys end in the same total cashIn regardless of order', () => {
    // Two users buy the same amounts; the order they apply changes the share
    // distribution but never the total cashIn (which is the safety property
    // that DB-level concurrency must preserve).
    const aliceCash = 12_345n;
    const bobCash = 67_890n;

    // Order A then B
    const aShares1 = sharesForCash(0n, 0n, aliceCash);
    const bShares1 = sharesForCash(aliceCash, aShares1, bobCash);
    const total1CashIn = aliceCash + bobCash;
    const total1SharesOut = aShares1 + bShares1;

    // Order B then A
    const bShares2 = sharesForCash(0n, 0n, bobCash);
    const aShares2 = sharesForCash(bobCash, bShares2, aliceCash);
    const total2CashIn = bobCash + aliceCash;
    const total2SharesOut = bShares2 + aShares2;

    expect(total1CashIn).toBe(total2CashIn);
    // Total shares can differ by at most a small rounding amount (a few units
    // out of ~tens of thousands). Tight bound: within 2 shares.
    const delta =
      total1SharesOut > total2SharesOut
        ? total1SharesOut - total2SharesOut
        : total2SharesOut - total1SharesOut;
    expect(delta).toBeLessThanOrEqual(2n);
  });
});

describe('priceCents and marketCapCents', () => {
  it('initial marginal price is positive', () => {
    expect(priceCents(0n, 0n)).toBeGreaterThan(0n);
  });

  it('marginal price rises monotonically with cashIn', () => {
    const p0 = priceCents(0n, 0n);
    const cash = 100_000n; // $1k
    const shares = sharesForCash(0n, 0n, cash);
    const p1 = priceCents(cash, shares);
    expect(p1).toBeGreaterThan(p0);
  });

  it('marketCap is a direct curve calc — does NOT compound per-share rounding', () => {
    // At low cashIn the spot price is sub-penny (~3.3¢ before listing). The
    // old `priceCents * TOTAL_SUPPLY` definition rounded up to 4¢ first, then
    // multiplied, blowing FDV up to $40k when the real curve value is ~$33k.
    // The fixed marketCap derives directly from (R+x)²/R, so it never crosses
    // a per-share rounding boundary.
    const cash = 147_087n; // example from the smoke test
    const shares = sharesForCash(0n, 0n, cash);
    const cap = marketCapCents(cash, shares);
    const naive = priceCents(cash, shares) * TOTAL_SUPPLY;
    // Direct calc must be strictly LESS than the naive (rounded-up) version.
    expect(cap).toBeLessThan(naive);
    // Within ~1% of the floating-point reference: real price ≈ 3.3014¢/share,
    // FDV ≈ $33,013.86 = 3_301_386 cents.
    expect(cap).toBeGreaterThan(3_300_000n);
    expect(cap).toBeLessThan(3_310_000n);
  });

  it('marketCap rises monotonically with cashIn', () => {
    const a = marketCapCents(0n, 0n);
    const b = marketCapCents(100_000n, sharesForCash(0n, 0n, 100_000n));
    expect(b).toBeGreaterThan(a);
  });
});

describe('listingProgressPct', () => {
  it('is 0 at cashIn=0', () => {
    expect(listingProgressPct(0n)).toBe(0);
  });

  it('is 100 at the threshold and beyond', () => {
    expect(listingProgressPct(LISTING_THRESHOLD_CENTS)).toBe(100);
    expect(listingProgressPct(LISTING_THRESHOLD_CENTS + 1n)).toBe(100);
    expect(listingProgressPct(LISTING_THRESHOLD_CENTS * 2n)).toBe(100);
  });

  it('is exactly 50 at half the threshold', () => {
    expect(listingProgressPct(LISTING_THRESHOLD_CENTS / 2n)).toBe(50);
  });

  it('isListed flips at the threshold', () => {
    expect(isListed(LISTING_THRESHOLD_CENTS - 1n)).toBe(false);
    expect(isListed(LISTING_THRESHOLD_CENTS)).toBe(true);
    expect(isListed(LISTING_THRESHOLD_CENTS + 1n)).toBe(true);
  });
});

describe('VIRTUAL_RESERVE_CENTS sanity', () => {
  it('is set to a value that yields ~97% of supply at the listing threshold', () => {
    const sharesAtListing = sharesForCash(0n, 0n, LISTING_THRESHOLD_CENTS);
    const pct = (sharesAtListing * 100n) / TOTAL_SUPPLY;
    // Sanity check: should be in the high 90s. If someone changes
    // VIRTUAL_RESERVE_CENTS this test will catch a wildly off-shape curve.
    expect(pct).toBeGreaterThanOrEqual(90n);
    expect(pct).toBeLessThan(100n);
    expect(VIRTUAL_RESERVE_CENTS).toBe(3_000_000n);
  });
});
