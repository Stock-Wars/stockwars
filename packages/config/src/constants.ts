// Pricing engine — AMM bonding curve `y = TOTAL_SUPPLY - (TOTAL_SUPPLY * R) / (R + x)`.
// `x` is cumulative cashIn in cents, so the virtual reserve must be in cents too
// for dimensional consistency. $30,000 of virtual liquidity gives a curve where
// the $1M listing threshold burns ~97% of supply — pump-and-dump stays satisfying
// without the first dollar consuming half the float.
export const TOTAL_SUPPLY = 1_000_000n; // 1M shares per stock
export const VIRTUAL_RESERVE_CENTS = 3_000_000n; // $30,000 of virtual liquidity
export const LISTING_THRESHOLD_CENTS = 100_000_000n; // $1,000,000 cumulative cashIn

// Trading
export const MIN_TRADE_CENTS = 100n; // $1.00 minimum trade size — prevents dust spam

// Economy (all values in cents)
export const STARTING_BALANCE_CENTS = 1_000_000n; // 10,000 cash
export const STOCK_CREATION_COST_CENTS = 100_000n; // 1,000 cash
export const CREATOR_INITIAL_BUYIN_CENTS = 50_000n; // 500 cash
export const TRADING_FEE_PCT = 0.03; // 3% standard
export const VIP_TRADING_FEE_PCT = 0.01; // 1% for VIP
// `CREATOR_MAX_HOLD_PCT` is gone on purpose. The earlier 30% cap was
// the canonical anti-rug-pull rule; we retired it so creators can
// freely pump-and-dump their own stocks. Rug pulls are part of the
// game.

// Stock creation limits
export const STOCK_CREATION_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_STOCKS_PER_MONTH_FREE = 10;
export const MAX_STOCKS_PER_MONTH_VIP = 30;

// Daily streak rewards (in cents)
export const DAILY_STREAK_REWARDS_CENTS = [
  10_000n, // Day 1: 100 cash
  20_000n, // Day 2: 200 cash
  40_000n, // Day 3: 400 cash
  80_000n, // Day 4: 800 cash
  150_000n, // Day 5: 1,500 cash
  300_000n, // Day 6: 3,000 cash
  500_000n, // Day 7: 5,000 cash + cosmetic
] as const;

// Referral
export const REFERRAL_REWARD_CENTS = 500_000n; // 5,000 cash to both parties
export const MAX_REFERRALS_PER_USER = 20;

// Gifting
export const DAILY_GIFT_CAP_CENTS = 100_000n; // 1,000 cash per day per user

// Currency packs
export const CURRENCY_PACKS = {
  starter: { priceUsd: 0.99, cashCents: 500_000n, bonus: 'cosmetic', firstTimeOnly: true },
  entry: { priceUsd: 1.99, cashCents: 1_000_000n, bonusPct: 0 },
  popular: { priceUsd: 4.99, cashCents: 3_000_000n, bonusPct: 20, highlight: 'Most Popular' },
  sweetSpot: { priceUsd: 9.99, cashCents: 7_000_000n, bonusPct: 40, highlight: 'Sweet Spot' },
  large: { priceUsd: 19.99, cashCents: 16_000_000n, bonusPct: 60 },
  whale: { priceUsd: 49.99, cashCents: 45_000_000n, bonusPct: 80, highlight: 'Whale Tier' },
  ultraWhale: {
    priceUsd: 99.99,
    cashCents: 100_000_000n,
    bonusPct: 100,
    highlight: 'Ultra Whale',
  },
} as const;

// VIP subscription pricing.
//
// `VIP_PRICE_USD_MONTHLY` is the steady-state monthly rate that the
// recurring Stripe subscription bills at after the intro window
// ends. `VIP_INTRO_PRICE_USD_MONTHLY` is the discounted price for
// new subscribers' first `VIP_INTRO_MONTHS` billing periods —
// configured at the Stripe-price level (a separate coupon /
// promotion-code attached to checkout) so the recurring price
// auto-rolls over on the third invoice. The dollar amounts surface
// directly in upsell copy.
//
// `VIP_PRICE_USD_ANNUAL` is the yearly all-in. At $74.99 it works
// out to ~$6.25/month equivalent — still cheaper than the monthly
// rack rate, even if you skip the intro discount.
export const VIP_PRICE_USD_MONTHLY = 9.99;
export const VIP_INTRO_PRICE_USD_MONTHLY = 4.99;
export const VIP_INTRO_MONTHS = 2;
export const VIP_PRICE_USD_ANNUAL = 74.99;
