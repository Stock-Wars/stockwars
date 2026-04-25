# Stock Wars — Phase 0: Scaffolding

## Mission
Scaffold the entire Stock Wars monorepo. This is the foundation for everything that follows. Read `CLAUDE.md` in the root of this folder first — it contains the full tech stack, design system, code conventions, and hard rules. Everything in this prompt aligns with what's in CLAUDE.md.

## What Stock Wars is
A social game where users create stocks of anything (memes, friends, inside jokes), trade them on an AMM bonding curve, and compete on leaderboards. Web-first, mobile (Expo + React Native) follows in a later phase. Target audience: teens 13+. Domain: stockwars.app.

## Folder Structure to Build

```
stockwars/
├── apps/
│   ├── web/              # Next.js 14 (App Router)
│   ├── api/              # Fastify backend
│   └── mobile/           # Expo placeholder (scaffolded but not configured)
├── packages/
│   ├── db/               # Prisma schema + generated client
│   ├── types/            # Shared TS types + Zod schemas
│   ├── api-client/       # Shared backend calls (placeholder)
│   ├── config/           # Game constants and pricing formula
│   └── design-tokens/    # Colors, typography, spacing
├── .github/
│   └── workflows/
│       └── ci.yml
├── .env.example
├── .gitignore
├── biome.json
├── package.json
├── pnpm-workspace.yaml
├── turbo.json
└── README.md
```

## Tech Stack (from CLAUDE.md)

- Node.js 20 LTS + TypeScript strict mode everywhere
- Backend: **Fastify** (NOT Express)
- Database: PostgreSQL via Prisma ORM
- Real-time: Socket.IO (basic config only this phase, no events yet)
- Web frontend: Next.js 14 App Router + Tailwind CSS + shadcn/ui
- Mobile: Expo + React Native (placeholder only this phase)
- Auth: Clerk (web SDK in Phase 0; mobile SDK deferred)
- Payments: Stripe (placeholder env vars only this phase)
- Validation: Zod
- Tooling: pnpm + Turborepo + Biome (NOT ESLint/Prettier) + Vitest + Husky + lint-staged

## Database Schema for `packages/db/prisma/schema.prisma`

All monetary values stored as `BigInt` in cents (no floats, ever).

### Models for Phase 0:

**User**
- `id` String @id @default(cuid())
- `clerkId` String @unique (nullable for ephemeral accounts)
- `username` String @unique
- `email` String? @unique (nullable for ephemeral)
- `cashBalance` BigInt @default(1000000) — 10,000 cash in cents
- `isAdmin` Boolean @default(false)
- `isBanned` Boolean @default(false)
- `banReason` String?
- `strikes` Int @default(0)
- `hasPurchasedStarterPack` Boolean @default(false)
- `referralCode` String @unique
- `referredByUserId` String?
- `referralCount` Int @default(0)
- `lastDailyClaimAt` DateTime?
- `streakDays` Int @default(0)
- `createdAt` DateTime @default(now())
- `accountClaimedAt` DateTime? (set when ephemeral account claims an email)

**Stock**
- `id` String @id @default(cuid())
- `ticker` String @unique (uppercase, alphanumeric, max 10 chars)
- `displayName` String
- `description` String? @db.Text
- `creatorId` String (FK to User)
- `cashIn` BigInt @default(0) — total cash flowed in
- `sharesOut` BigInt @default(0) — total shares held by traders
- `allTimeHighCents` BigInt @default(0)
- `volume24hCents` BigInt @default(0)
- `holderCount` Int @default(0)
- `status` StockStatus @default(ACTIVE)
- `moderationFlag` String?
- `createdAt` DateTime @default(now())
- `lastTradedAt` DateTime @default(now())
- `listedAt` DateTime? (set when stock graduates by hitting cashIn >= LISTING_THRESHOLD)
- Index on `cashIn` desc (for leaderboard)
- Index on `volume24hCents` desc
- Index on `createdAt` desc
- Index on `status`

**StockStatus enum**: ACTIVE, UNDER_REVIEW, REMOVED, FROZEN, LISTED

**Holding**
- `id` String @id @default(cuid())
- `userId` String (FK to User)
- `stockId` String (FK to Stock)
- `shares` BigInt
- `avgBuyPriceCents` BigInt
- `createdAt` DateTime @default(now())
- `updatedAt` DateTime @updatedAt
- @@unique([userId, stockId])
- Index on userId, stockId

**Trade**
- `id` String @id @default(cuid())
- `userId` String
- `stockId` String
- `type` TradeType
- `shares` BigInt
- `pricePerShareCents` BigInt
- `totalCents` BigInt
- `feeCents` BigInt @default(0)
- `createdAt` DateTime @default(now())
- Index on (userId, createdAt desc)
- Index on (stockId, createdAt desc)

**TradeType enum**: BUY, SELL

**PriceHistory**
- `id` String @id @default(cuid())
- `stockId` String
- `priceCents` BigInt
- `timestamp` DateTime @default(now())
- Index on (stockId, timestamp desc)

**Transaction** (audit log)
- `id` String @id @default(cuid())
- `userId` String
- `amountCents` BigInt (positive = credit, negative = debit)
- `balanceBeforeCents` BigInt
- `balanceAfterCents` BigInt
- `reason` TransactionReason
- `externalRef` String? @unique (sparse — for Stripe event idempotency)
- `metadata` Json?
- `createdAt` DateTime @default(now())
- Index on (userId, createdAt desc)

**TransactionReason enum**: STRIPE_PURCHASE, SIGNUP_BONUS, DAILY_BONUS, REFERRAL_BONUS, TRADE_BUY, TRADE_SELL, STOCK_CREATION_FEE, PLATFORM_FEE, GIFT_SENT, GIFT_RECEIVED, REFUND, ADMIN_ADJUSTMENT

**ModerationReport**
- `id` String @id @default(cuid())
- `reporterId` String
- `targetType` String — 'stock' | 'user' | 'comment'
- `targetId` String
- `reason` String
- `status` String @default("pending") — pending | resolved | dismissed
- `resolution` String?
- `createdAt` DateTime @default(now())
- `resolvedAt` DateTime?
- Index on (status, createdAt)

## `packages/config/src/index.ts` — Game Constants

Export the following constants. These must match CLAUDE.md exactly:

```typescript
// Pricing engine
export const TOTAL_SUPPLY = 1_000_000n;       // 1M shares per stock
export const VIRTUAL_RESERVE = 30_000n;        // controls curve steepness
export const LISTING_THRESHOLD_CENTS = 100_000_000n; // 1,000,000 cash to list

// Economy (all values in cents)
export const STARTING_BALANCE_CENTS = 1_000_000n;     // 10,000 cash
export const STOCK_CREATION_COST_CENTS = 100_000n;    // 1,000 cash
export const CREATOR_INITIAL_BUYIN_CENTS = 50_000n;   // 500 cash
export const TRADING_FEE_PCT = 0.03;                  // 3% standard
export const VIP_TRADING_FEE_PCT = 0.01;              // 1% for VIP
export const CREATOR_MAX_HOLD_PCT = 0.30;             // 30% of supply
export const DAILY_EXTRACTION_CAP_CENTS = 2_500_000n; // 25,000 cash per stock per 24h

// Stock creation limits
export const STOCK_CREATION_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
export const MAX_STOCKS_PER_MONTH_FREE = 10;
export const MAX_STOCKS_PER_MONTH_VIP = 30;

// Daily streak rewards (in cents)
export const DAILY_STREAK_REWARDS_CENTS = [
  10_000n,    // Day 1: 100 cash
  20_000n,    // Day 2: 200 cash
  40_000n,    // Day 3: 400 cash
  80_000n,    // Day 4: 800 cash
  150_000n,   // Day 5: 1,500 cash
  300_000n,   // Day 6: 3,000 cash
  500_000n,   // Day 7: 5,000 cash + cosmetic
];

// Referral
export const REFERRAL_REWARD_CENTS = 500_000n;  // 5,000 cash to both parties
export const MAX_REFERRALS_PER_USER = 20;

// Gifting
export const DAILY_GIFT_CAP_CENTS = 100_000n;   // 1,000 cash per day per user

// Currency packs
export const CURRENCY_PACKS = {
  starter:    { priceUsd: 0.99,  cashCents: 500_000n,    bonus: 'cosmetic', firstTimeOnly: true },
  entry:      { priceUsd: 1.99,  cashCents: 1_000_000n,  bonusPct: 0 },
  popular:    { priceUsd: 4.99,  cashCents: 3_000_000n,  bonusPct: 20, highlight: 'Most Popular' },
  sweetSpot:  { priceUsd: 9.99,  cashCents: 7_000_000n,  bonusPct: 40, highlight: 'Sweet Spot' },
  large:      { priceUsd: 19.99, cashCents: 16_000_000n, bonusPct: 60 },
  whale:      { priceUsd: 49.99, cashCents: 45_000_000n, bonusPct: 80, highlight: 'Whale Tier' },
  ultraWhale: { priceUsd: 99.99, cashCents: 100_000_000n, bonusPct: 100, highlight: 'Ultra Whale' },
};

// VIP subscription
export const VIP_PRICE_USD_MONTHLY = 4.99;
export const VIP_PRICE_USD_ANNUAL = 39.99;
```

## `packages/design-tokens/src/index.ts` — Design Tokens

```typescript
export const colors = {
  primary:        '#C4FF00',  // electric lime
  background:     '#0A0E1A',  // midnight
  surface:        '#131829',  // cards, panels
  surfaceElev:    '#1C2238',  // modals, dropdowns
  border:         '#252B42',
  textPrimary:    '#F2F4FF',
  textSecondary:  '#8B92B0',
  success:        '#34D399',  // up
  danger:         '#F87171',  // down
  goldAccent:     '#FBBF24',  // top stocks, achievements
} as const;

export const typography = {
  display:  'Space Grotesk',
  body:     'Inter',
  mono:     'JetBrains Mono',
} as const;

export const spacing = {
  xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32, '3xl': 48,
} as const;

export const radius = {
  sm: 8, md: 12, lg: 16, xl: 20, full: 9999,
} as const;
```

## `packages/types/src/index.ts` — Shared Zod Schemas

Create initial Zod schemas for User, Stock, Trade, and Holding. These should mirror the Prisma models but in Zod form for runtime validation. Export inferred types using `z.infer`.

## `apps/api` — Fastify Backend

- TypeScript with strict mode
- Fastify server listening on port 3001
- `/health` endpoint returning `{ status: 'ok', timestamp: <iso> }`
- CORS configured to allow localhost:3000 in development
- Socket.IO server initialized but no events registered yet
- Prisma client singleton in `src/lib/prisma.ts`
- Env validation via Zod in `src/config.ts` (load from `.env`)
- Entry point: `src/server.ts`
- Hot reload via `tsx watch`

## `apps/web` — Next.js Frontend

- Next.js 14 App Router with TypeScript strict mode
- Tailwind CSS configured with the design tokens from `packages/design-tokens`
- shadcn/ui initialized (TypeScript yes, style "Default", base color "Slate", CSS variables yes)
- Clerk middleware configured (use the Clerk Next.js SDK)
- Placeholder homepage at `/` showing the live ticker banner concept and a "Start Trading - No Signup" CTA (just static for Phase 0, no real functionality)
- Configure custom fonts: Space Grotesk, Inter, JetBrains Mono via `next/font/google`
- Tailwind config extends with the color palette from design tokens
- Dark mode by default (the app is always dark)

## `apps/mobile` — Expo Placeholder

- Initialize an Expo project with TypeScript template
- Don't configure deeply this phase — just enough that `npx expo start` runs without errors
- Add a placeholder `App.tsx` that displays "Stock Wars Mobile - Coming Soon"
- Don't install Clerk mobile SDK yet (deferred to mobile phase)

## Root Configuration Files

### `package.json`
- Workspace config for pnpm
- Scripts: `dev`, `build`, `lint`, `format`, `typecheck`, `test`, `db:migrate`, `db:studio`
- Turbo as devDependency
- Biome as devDependency
- Husky as devDependency
- TypeScript as devDependency

### `pnpm-workspace.yaml`
```yaml
packages:
  - "apps/*"
  - "packages/*"
```

### `turbo.json`
Standard Turbo config with tasks for build, dev, typecheck, test, lint.

### `biome.json`
Biome config for lint + format. Use 2-space indent, single quotes, trailing commas where valid, semi colons required.

### `.env.example`
List every env var needed:
```
# Database
DATABASE_URL="postgresql://USERNAME@localhost:5432/stockwars"

# Clerk
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=

# Stripe (placeholders, not used in Phase 0)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=

# API config
API_PORT=3001
NEXT_PUBLIC_API_URL="http://localhost:3001"

# App config
APP_URL="http://localhost:3000"

# Observability (placeholders)
SENTRY_DSN=
NEXT_PUBLIC_POSTHOG_KEY=
NEXT_PUBLIC_POSTHOG_HOST="https://app.posthog.com"
```

### `.gitignore`
Standard Node + Next.js + Expo + macOS gitignore. MUST include `.env`, `node_modules`, `.next`, `dist`, `*.log`, `.DS_Store`, `.turbo`.

### `README.md`
Setup instructions for a fresh clone:
1. Prerequisites (Node 20, pnpm, Postgres running locally)
2. `pnpm install`
3. Copy `.env.example` to `.env` and fill in values
4. `pnpm db:migrate` to create database tables
5. `pnpm dev` to start web + api together
6. Visit localhost:3000 (web) and localhost:3001/health (api)

### `.github/workflows/ci.yml`
GitHub Actions workflow that runs on PR:
- Checkout
- Setup Node 20 + pnpm
- `pnpm install`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test`

## Husky + lint-staged

- Husky pre-commit hook runs lint-staged
- lint-staged config: run `biome check --apply` on staged files

## Acceptance Criteria

Phase 0 is complete when ALL of these pass:

- [ ] `pnpm install` completes without errors
- [ ] `pnpm dev` starts web and api concurrently with no errors
- [ ] localhost:3000 shows the Stock Wars placeholder homepage with the design system applied (lime + midnight, correct fonts loaded)
- [ ] localhost:3001/health returns `{ status: 'ok', timestamp: ... }` with HTTP 200
- [ ] Prisma client generates from schema successfully (`pnpm db:migrate` creates tables)
- [ ] `pnpm typecheck` passes across the monorepo with zero errors
- [ ] `pnpm lint` passes with Biome
- [ ] `.env.example` exists; `.env` is gitignored
- [ ] README contains accurate setup instructions
- [ ] Husky pre-commit hook is wired up
- [ ] GitHub Actions workflow file exists at `.github/workflows/ci.yml`
- [ ] `apps/mobile` exists as an Expo placeholder that runs without errors when `npx expo start` is invoked
- [ ] Clerk middleware is wired into `apps/web` (test/development keys configured via env)

## Hard Rules (from CLAUDE.md, repeated)

- TypeScript strict mode is non-negotiable. No `any`. No `@ts-ignore` without an explanation comment.
- Every monetary value is stored as `BigInt` in cents. Never floats.
- Never deploy. Local builds and tests only. Confirm with me before any deployment commands.
- Never use Express. Fastify only.
- Never use ESLint or Prettier. Biome only.

## Working Style

- Walk me through what you're doing as you go.
- When you hit a decision point that isn't covered above, ask me before guessing.
- When you encounter errors, paste them and let me know what you tried before retrying.
- If you need API keys (Clerk, etc.) that I haven't provided yet, pause and ask.

## What's NOT in Phase 0 (deferred to later phases)

- Real authentication flows (Phase 1)
- User profiles (Phase 1)
- Stock creation logic (Phase 2)
- Trading engine implementation (Phase 2)
- Leaderboards (Phase 3)
- Stripe integration (Phase 4)
- Moderation tooling (Phase 5)
- Mobile app development (Phase 7)

Stay focused on scaffolding only. Ship a working foundation, not features.
