// Phase 7: tier-keyed currency-pack rewards. The Prisma `CurrencyPackTier`
// enum is the contract — this table is its single source of truth. Don't
// recompute bonuses from a base value; the `cashCents` here are AFTER-bonus
// totals and any drift between table + math will silently double-grant.
//
// USD prices are plain numbers (in cents) because they fit in Int comfortably.
// In-game cash is BigInt cents because Stock Wars money uses BigInt everywhere.

export type CurrencyPackTier =
  | 'PACK_099'
  | 'PACK_199'
  | 'PACK_499'
  | 'PACK_999'
  | 'PACK_1999'
  | 'PACK_4999'
  | 'PACK_9999';

export type CurrencyPackReward = {
  /** Gross USD price in cents — what Stripe actually charges. */
  priceCents: number;
  /**
   * Marketing "original" price in cents, shown struck-through above
   * `priceCents`. Anchor pricing — sets the customer's reference
   * point so the live price reads as a discount.
   *
   * The discount LADDERS up the tier list: cheap tiers ship with no
   * anchor at all (originalPriceCents === priceCents, the UI hides
   * the strike + savings chip), and the discount widens as tiers
   * get more expensive. The "you save more by spending more" framing
   * pulls users up the price column without lying about the small
   * tiers being on sale.
   *
   * UI rule: `originalPriceCents === priceCents` → no anchor renders.
   *           `originalPriceCents > priceCents`  → strike + −X% chip.
   */
  originalPriceCents: number;
  /** In-game cash granted (after-bonus). BigInt cents. */
  cashCents: bigint;
  /** Bonus % shown on the pack card. Already baked into `cashCents`. */
  bonusPct: number;
  /** Optional cosmetic identifier granted alongside the cash. Reserved
   *  for future curated cosmetics — currently unset on every tier
   *  because the prior pack-tier cosmetics ("starter_badge",
   *  "whale_badge", etc.) never rendered anywhere user-facing once
   *  the prestige system replaced the old VIP badge row. The Bronze
   *  prestige badge is granted via the paid path in
   *  `checkAndAwardPersistentTiers`, not via this field. */
  cosmetic?: string;
  /** Marketing label shown on the pack card. */
  label: string;
  /** Visual highlight (e.g. "Most popular" lime border). */
  highlight?: string;
};

// Discount ladder, by tier: 0% / 0% / 23% / 29% / 33% / 38% / 44%.
// Cheap tiers carry no anchor (no fake "discount"); the savings
// widen monotonically as the tier price climbs.
export const CURRENCY_PACK_REWARDS: Record<CurrencyPackTier, CurrencyPackReward> = {
  PACK_099: {
    priceCents: 99,
    originalPriceCents: 99, // no anchor — entry tier, full price
    cashCents: 500_000n,
    bonusPct: 0,
    label: 'Starter',
  },
  PACK_199: {
    priceCents: 199,
    originalPriceCents: 199, // no anchor — second-cheapest tier
    cashCents: 1_000_000n,
    bonusPct: 0,
    label: 'Entry level',
  },
  PACK_499: {
    priceCents: 499,
    originalPriceCents: 649, // ~23% off
    cashCents: 3_000_000n,
    bonusPct: 20,
    label: 'Most popular',
    highlight: 'Most popular',
  },
  PACK_999: {
    priceCents: 999,
    originalPriceCents: 1399, // ~29% off
    cashCents: 7_000_000n,
    bonusPct: 40,
    label: 'Sweet spot',
    highlight: 'Sweet spot',
  },
  PACK_1999: {
    priceCents: 1999,
    originalPriceCents: 2999, // ~33% off
    cashCents: 16_000_000n,
    bonusPct: 60,
    label: 'Big bag',
  },
  PACK_4999: {
    priceCents: 4999,
    originalPriceCents: 7999, // ~38% off
    cashCents: 45_000_000n,
    bonusPct: 80,
    label: 'Whale tier',
  },
  PACK_9999: {
    priceCents: 9999,
    originalPriceCents: 17999, // ~44% off
    cashCents: 100_000_000n,
    bonusPct: 100,
    label: 'Ultra whale',
  },
};

export const CURRENCY_PACK_TIERS: readonly CurrencyPackTier[] = [
  'PACK_099',
  'PACK_199',
  'PACK_499',
  'PACK_999',
  'PACK_1999',
  'PACK_4999',
  'PACK_9999',
] as const;
