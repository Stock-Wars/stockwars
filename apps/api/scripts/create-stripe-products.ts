// Phase 7 setup: one-shot creator for the VIP product (recurring monthly +
// yearly prices) and the Currency Pack product (seven one-time prices).
// Idempotent on the Stripe side via metadata.stockwarsPriceSlot — re-running
// returns the existing price ids instead of creating duplicates.
//
// Run with: pnpm tsx apps/api/scripts/create-stripe-products.ts
//
// Output is a block of `STRIPE_PRICE_* = price_xxx` env-style lines, ready to
// paste into the root .env. The script doesn't write the .env itself —
// editing it from a script invites destruction of unrelated values.

import '../src/lib/load-root-env.js';
import { CURRENCY_PACK_REWARDS, CURRENCY_PACK_TIERS } from '@stockwars/config';
import Stripe from 'stripe';

const SECRET = process.env.STRIPE_SECRET_KEY;
if (!SECRET) {
  console.error('STRIPE_SECRET_KEY missing in .env');
  process.exit(1);
}
if (SECRET.startsWith('sk_live_')) {
  console.error('Refusing to create products with a sk_live_* key. Use a test key.');
  process.exit(1);
}

const stripe = new Stripe(SECRET, {
  apiVersion: '2024-11-20.acacia',
  typescript: true,
});

// We tag every Stripe Price with a stockwarsPriceSlot metadata key so a
// follow-up run finds the existing row instead of duplicating it. The slot
// names mirror the env-var names exactly.
type Slot =
  | 'STRIPE_PRICE_VIP_MONTHLY'
  | 'STRIPE_PRICE_VIP_YEARLY'
  | 'STRIPE_PRICE_PACK_099'
  | 'STRIPE_PRICE_PACK_199'
  | 'STRIPE_PRICE_PACK_499'
  | 'STRIPE_PRICE_PACK_999'
  | 'STRIPE_PRICE_PACK_1999'
  | 'STRIPE_PRICE_PACK_4999'
  | 'STRIPE_PRICE_PACK_9999';

async function findExistingPriceBySlot(slot: Slot): Promise<string | null> {
  // Stripe doesn't index metadata for `prices.list` query directly, so we
  // pull recent active prices and filter client-side. 100 is plenty given we
  // only ever create 9 here.
  const res = await stripe.prices.list({ active: true, limit: 100 });
  for (const p of res.data) {
    if (p.metadata?.stockwarsPriceSlot === slot) return p.id;
  }
  return null;
}

async function findOrCreateProduct(metadataKey: string, name: string, description: string) {
  const products = await stripe.products.list({ active: true, limit: 100 });
  for (const p of products.data) {
    if (p.metadata?.stockwarsProductKey === metadataKey) return p;
  }
  return stripe.products.create({
    name,
    description,
    metadata: { stockwarsProductKey: metadataKey },
  });
}

async function ensurePrice(opts: {
  slot: Slot;
  productId: string;
  unitAmount: number; // USD cents
  recurring?: 'month' | 'year';
  nickname: string;
}): Promise<string> {
  const existing = await findExistingPriceBySlot(opts.slot);
  if (existing) {
    console.error(`[reuse] ${opts.slot} = ${existing}`);
    return existing;
  }
  const price = await stripe.prices.create({
    product: opts.productId,
    unit_amount: opts.unitAmount,
    currency: 'usd',
    nickname: opts.nickname,
    metadata: { stockwarsPriceSlot: opts.slot },
    ...(opts.recurring ? { recurring: { interval: opts.recurring } } : {}),
  });
  console.error(`[create] ${opts.slot} = ${price.id}`);
  return price.id;
}

async function main() {
  console.error('Stripe TEST MODE — creating products + prices');

  const vipProduct = await findOrCreateProduct(
    'stockwars_vip',
    'Stock Wars VIP',
    '1% trade fees, 30 stock creations / month, custom branding, profile flair, infinite username changes.',
  );
  console.error(`VIP product: ${vipProduct.id}`);

  const packProduct = await findOrCreateProduct(
    'stockwars_currency_pack',
    'Stock Wars Currency Pack',
    'In-game cash for Stock Wars. Play money — no cash-out, no securities exchange.',
  );
  console.error(`Currency Pack product: ${packProduct.id}`);

  const out: Record<Slot, string> = {} as Record<Slot, string>;

  out.STRIPE_PRICE_VIP_MONTHLY = await ensurePrice({
    slot: 'STRIPE_PRICE_VIP_MONTHLY',
    productId: vipProduct.id,
    unitAmount: 499,
    recurring: 'month',
    nickname: 'VIP Monthly',
  });
  out.STRIPE_PRICE_VIP_YEARLY = await ensurePrice({
    slot: 'STRIPE_PRICE_VIP_YEARLY',
    productId: vipProduct.id,
    unitAmount: 3999,
    recurring: 'year',
    nickname: 'VIP Yearly',
  });

  for (const tier of CURRENCY_PACK_TIERS) {
    const reward = CURRENCY_PACK_REWARDS[tier];
    const slot = `STRIPE_PRICE_${tier}` as Slot;
    out[slot] = await ensurePrice({
      slot,
      productId: packProduct.id,
      unitAmount: reward.priceCents,
      nickname: `${reward.label} ($${(reward.priceCents / 100).toFixed(2)})`,
    });
  }

  // The actual stdout output is the env block — easy to paste straight into
  // the .env file. Logs go to stderr above so they don't pollute the block.
  console.log('');
  console.log('# --- Stock Wars price IDs (test mode) — paste into .env ---');
  for (const [k, v] of Object.entries(out)) {
    console.log(`${k}=${v}`);
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
