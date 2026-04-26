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
});

export type Env = z.infer<typeof EnvSchema>;

const raw = {
  ...process.env,
  CLERK_PUBLISHABLE_KEY:
    process.env.CLERK_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
};
export const env: Env = EnvSchema.parse(raw);

export const clerkEnabled = Boolean(env.CLERK_SECRET_KEY && env.CLERK_PUBLISHABLE_KEY);
