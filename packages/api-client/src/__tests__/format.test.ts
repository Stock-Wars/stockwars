import { describe, expect, it } from 'vitest';
import { formatDollars, formatPctOfSupply, formatPrice } from '../index.js';

describe('formatPrice precision ladder (input is centi-cents)', () => {
  // 1 ccent = $0.0001.
  // 100 ccents = 1 cent = $0.01.
  // 10_000 ccents = 100 cents = $1.
  // 1_000_000 ccents = $100.

  it('shows 4 decimals for sub-dollar prices', () => {
    expect(formatPrice(331n)).toBe('$0.0331'); // 3.31¢
    expect(formatPrice(305n)).toBe('$0.0305');
    expect(formatPrice(1n)).toBe('$0.0001');
    expect(formatPrice(50n)).toBe('$0.0050');
  });

  it('shows 2 decimals for $1 ≤ price < $100', () => {
    expect(formatPrice(10_000n)).toBe('$1.00'); // exactly $1
    expect(formatPrice(124_500n)).toBe('$12.45'); // $12.45
    expect(formatPrice(999_999n)).toBe('$99.99'); // just below $100 (ccents floor)
  });

  it('drops cents and adds commas for prices ≥ $100', () => {
    expect(formatPrice(1_000_000n)).toBe('$100');
    expect(formatPrice(12_470_000n)).toBe('$1,247');
    expect(formatPrice(123_450_000n)).toBe('$12,345');
  });

  it('handles negative prices with sign', () => {
    expect(formatPrice(-331n)).toBe('-$0.0331');
    expect(formatPrice(-124_500n)).toBe('-$12.45');
  });

  it('does NOT collapse to formatDollars precision below $1', () => {
    // formatDollars works in cents and would round 3.31¢ to "$0.04" via the
    // bonding curve's integer-cents `priceCents`. formatPrice operates on
    // ccents and preserves the sub-penny detail.
    expect(formatDollars(4n)).toBe('$0.04'); // a 4-cent integer price
    expect(formatPrice(331n)).toBe('$0.0331');
  });
});

describe('formatPctOfSupply', () => {
  it('uses 2 decimals by default', () => {
    expect(formatPctOfSupply(1.64)).toBe('1.64%');
    expect(formatPctOfSupply(12.74)).toBe('12.74%');
    expect(formatPctOfSupply(30)).toBe('30.00%');
  });

  it('exact zero is "0.00%" — no precision bump', () => {
    expect(formatPctOfSupply(0)).toBe('0.00%');
  });

  it('falls back to 4 decimals only when 2 would round to 0.00 but value is non-zero', () => {
    expect(formatPctOfSupply(0.005)).toBe('0.0050%');
    expect(formatPctOfSupply(0.0001)).toBe('0.0001%');
    expect(formatPctOfSupply(0.01)).toBe('0.01%');
  });
});
