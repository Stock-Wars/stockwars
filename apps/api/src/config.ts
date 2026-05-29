// Side-effect import: backfill process.env from the monorepo root .env BEFORE
// Zod reads it below. Must be the first import.
import './lib/load-root-env.js';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().url().optional(),
  CLERK_SECRET_KEY: z
    .string()
    .regex(/^sk_(test|live)_[A-Za-z0-9]+$/, 'CLERK_SECRET_KEY must be a real Clerk key')
    .optional(),
  CLERK_PUBLISHABLE_KEY: z.string().optional(),
  // CLERK_WEBHOOK_SECRET is no longer required — auth uses lazy provisioning,
  // not webhooks. Kept here as `unknown` so a stale .env entry doesn't fail
  // validation, in case someone reintroduces webhooks in a future phase.
  CLERK_WEBHOOK_SECRET: z.string().optional(),
  GUEST_EMAIL_DOMAIN: z.string().default('stockwars.app'),
  CLEANUP_DRY_RUN: z
    .union([z.boolean(), z.string()])
    .default(false)
    .transform((v) => v === true || v === 'true' || v === '1'),
  // Waitlist (pre-launch). Resend handles audience + welcome-email
  // delivery. When the key is missing in dev we log payloads instead
  // of sending; in production the absence is a hard config error
  // (caught by the route, not the schema, so prod boots with the
  // waitlist disabled rather than refusing to start).
  RESEND_API_KEY: z.string().optional(),
  RESEND_AUDIENCE_ID: z.string().optional(),
  // Salt mixed into the SHA-256 of the request IP before storing
  // ipHash on a WaitlistEntry. Default keeps tests reproducible;
  // override in any env that holds real signups.
  WAITLIST_IP_SALT: z.string().default('sw-waitlist-default-salt'),
  // Sender address for waitlist welcome emails. Domain must be
  // verified in Resend before this address can send in production.
  WAITLIST_FROM_EMAIL: z.string().default('Stock Wars <hi@stockwars.app>'),

  // Phase 7 — Stripe. All optional at the API level so the server
  // still boots in dev without a Stripe configuration. The route
  // layer + the boot-time assertTestMode() call enforce the actual
  // safety contract (no live keys without explicit override).
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  // String literal "true" to allow live keys. Anything else (incl.
  // unset / "false" / "1") keeps live mode locked out. Schema
  // accepts the raw string; assertStripeMode() does the comparison.
  STRIPE_LIVE_MODE_ENABLED: z.string().optional(),
  STRIPE_PRICE_VIP_MONTHLY: z.string().optional(),
  STRIPE_PRICE_VIP_YEARLY: z.string().optional(),
  // Stripe coupon id for the monthly intro discount. Configure the
  // coupon Stripe-side with `duration: 'repeating'` and
  // `duration_in_months` set to VIP_INTRO_MONTHS from
  // packages/config. When set, the monthly checkout session attaches
  // it as a discount; when unset, monthly checkout runs at full
  // price (so a misconfigured env doesn't block sign-ups).
  STRIPE_COUPON_VIP_INTRO_MONTHLY: z.string().optional(),
  STRIPE_PRICE_PACK_099: z.string().optional(),
  STRIPE_PRICE_PACK_199: z.string().optional(),
  STRIPE_PRICE_PACK_499: z.string().optional(),
  STRIPE_PRICE_PACK_999: z.string().optional(),
  STRIPE_PRICE_PACK_1999: z.string().optional(),
  STRIPE_PRICE_PACK_4999: z.string().optional(),
  STRIPE_PRICE_PACK_9999: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

const raw = {
  ...process.env,
  CLERK_PUBLISHABLE_KEY:
    process.env.CLERK_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
};
export const env: Env = EnvSchema.parse(raw);

export const clerkEnabled = Boolean(env.CLERK_SECRET_KEY && env.CLERK_PUBLISHABLE_KEY);
