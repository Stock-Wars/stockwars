# Stock Wars — Project Context for Claude Code

## What this project is
Stock Wars is a social game where users create stocks of anything (memes, friends, inside jokes), trade them with each other, and compete on leaderboards. Target audience is teens 13+. Web product launches first, mobile (React Native) follows.

Domain: stockwars.app
Email: support@stockwars.app

## Currency: virtual dollars

Stock Wars uses a virtual currency displayed as US dollar amounts. This is **fake money** — there is no cash-out, no conversion to real currency, no securities exchange behavior. The dollar notation is purely a parody/skin over a play-money system. Real money is only involved when users buy currency packs or VIP subscriptions via Stripe.

**UI display rules:**
- Always show with `$` prefix and standard US formatting: `$10,000.00`, `$1,234,567.89`, `$0.50`
- Use comma separators for thousands and 2 decimal places for amounts under $1M
- For large amounts, abbreviate: `$1.2M`, `$4.5K`, `$2.3B`
- Use JetBrains Mono font (the `font-mono` token from design-tokens) for all monetary values
- Default text color: brand-lime for the user's own balance, brand-success (#34D399) for gains, brand-danger (#F87171) for losses
- Never write "cash" or "credits" or "coins" in the UI — always use the dollar notation

**Internal naming:**
- Database column `cashBalance` is kept as-is (legacy, internal, no user sees it)
- BigInt values stored as cents: `1000000n` cents = `$10,000.00` displayed
- API response fields use `balanceCents` and similar — internal only
- Constants: `STARTING_BALANCE_CENTS`, `STOCK_CREATION_COST_CENTS`, etc. stay named in cents
- Helper functions: `formatDollars(cents: bigint): string` is the canonical formatter

**Compliance reminders:**
- Always include "play money only" or "13+ only · play money only" in legal-adjacent UI surfaces (footer, signup screens, settings)
- Never describe Stock Wars as an "exchange," "broker," "trading platform" in legal copy — use "game," "simulator," "play-money game"
- The dollar amounts are a brand choice, not a regulatory position

## Tech stack — do not change without asking

### Backend
- Node.js 20 LTS + TypeScript (strict mode)
- Fastify (not Express)
- PostgreSQL + Prisma ORM
- Socket.IO for real-time
- Clerk for auth
- Stripe for web payments
- Hosted on Fly.io

### Frontend (web)
- Next.js 14 with App Router
- Tailwind CSS
- shadcn/ui components
- Hosted on Vercel

### Frontend (mobile, future phase)
- Expo + React Native (full native UI, no WebView)
- Apple IAP / Google Play Billing for mobile payments
- EAS for builds

### Observability
- PostHog for analytics (web + React Native SDKs)
- Sentry for errors (web + React Native SDKs)

### Tooling
- pnpm package manager
- Turborepo monorepo
- Biome for lint + format (not ESLint/Prettier)
- Vitest for tests
- Zod for runtime validation

## Folder structure (monorepo)

```
stockwars/
├── apps/
│   ├── web/              # Next.js
│   ├── mobile/           # Expo (future phase)
│   └── api/              # Fastify
├── packages/
│   ├── db/               # Prisma schema + client
│   ├── types/            # Shared TS types + Zod schemas
│   ├── api-client/       # Shared backend calls
│   ├── config/           # Constants, pricing formula
│   └── design-tokens/    # Colors, typography, spacing
└── (root configs)
```

Place new files in the correct app or package. Shared logic goes in packages, not apps. Always check existing files before creating new ones — do not duplicate functionality that already exists in the codebase.

## Web vs mobile

Web and mobile have separate UIs and share the same backend.

**Shared between web and mobile:** TypeScript types, API client, business logic, constants, design tokens (~30-40% of code via packages).

**Built separately:** UI components, navigation, forms, charts (~60-70% of code).

**Brand consistency** across platforms comes from the design-tokens package. Colors, fonts, voice, and iconography are unified. Layouts and interactions are optimized per platform — web has top nav and multi-column layouts, mobile has bottom tabs and single-column layouts.

When building web features, do not try to make them work on mobile. When building mobile features, do not copy the web layout. Each platform follows its own conventions.

## Code conventions

- TypeScript strict mode is non-negotiable. No `any`. No `@ts-ignore` without an explanation comment.
- Every API endpoint validates input with Zod before processing.
- Every monetary value is stored as `BigInt` in cents. Never floats. Never dollars as numbers.
- Every database operation that changes a balance must be atomic (single `findOneAndUpdate`-style operation with guards in the query). No read-modify-write patterns.
- Every payment transaction logs to an audit table with the external event ID as a unique-indexed `externalRef` for idempotency.
- Functions should be small. Prefer composition over deep nesting.
- Comments explain "why," not "what." The code shows what.

## Design system — apply consistently across web and mobile

### Color palette (Electric Lime + Midnight)
- Primary: `#C4FF00` (electric lime)
- Background: `#0A0E1A` (midnight)
- Surface: `#131829` (cards, panels)
- Surface elevated: `#1C2238` (modals, dropdowns)
- Border: `#252B42`
- Text primary: `#F2F4FF`
- Text secondary: `#8B92B0`
- Up / success: `#34D399`
- Down / danger: `#F87171`
- Gold accent: `#FBBF24` (top stocks, achievements)

### Typography
- Display (headings, big numbers): Space Grotesk Bold
- Body (UI text, descriptions): Inter
- Mono (prices, tickers, numerics, dollar amounts): JetBrains Mono
- Never introduce a new font without asking.

### Visual style
- Corner radius: 12-16px (medium rounding)
- Subtle elevation shadows for cards
- 1-2px borders for separation in dark surfaces
- Animations are generous but never block interaction
- Lucide icons throughout (consistent stroke width)
- Mobile-first: design for 375px width minimum, 44px tap targets

### Brand voice
- Confident, direct, competitive, self-aware
- Sounds like a chill teen, not a marketing department
- "Trade stocks of anything." NOT "Welcome to a comprehensive trading platform."
- "#1 stock right now" NOT "Currently leading in market capitalization"
- "Get $10,000 to start" NOT "Receive a starting balance of 10,000 credits"

## Pricing engine

This is an AMM bonding curve, not an order book. Do not implement order book matching.

Formula: `y = TOTAL_SUPPLY - (TOTAL_SUPPLY × VIRTUAL_RESERVE) / (VIRTUAL_RESERVE + x)`

- `TOTAL_SUPPLY` = 1,000,000 (1M shares per stock, whole numbers only)
- `VIRTUAL_RESERVE` = 30,000 (controls curve steepness)
- `x` = total cash spent on the stock (cumulative, in cents as BigInt)
- `y` = total shares bought out of supply

Per-stock state in DB: `cashIn` (BigInt cents) and `sharesOut` (BigInt). Everything else (current price, market cap, % change) is calculated from these two values. Never store derived values as state.

## Auth: lazy user provisioning, not webhooks

Stock Wars does NOT use Clerk webhooks for user lifecycle events. Instead, the auth middleware lazily creates the Postgres `User` row the first time it sees a Clerk session whose `clerkId` isn't in our DB. The flow:

1. Frontend calls `POST /api/auth/create-guest` → API uses Clerk Backend SDK to create the Clerk user, returns a sign-in ticket.
2. Frontend exchanges the ticket via Clerk's `signIn.create({ strategy: 'ticket' })`, then `setActive`, then navigates.
3. First authenticated API request hits the auth middleware. It verifies the JWT, sees no Postgres `User`, calls `provisionUserFromClerk(clerkId)` which pulls the username/email from the Clerk Backend SDK, creates the `User` row with `cashBalance: STARTING_BALANCE_CENTS`, and writes a `SIGNUP_BONUS` `Transaction` row with `externalRef: clerk:user.created:<clerkId>` for idempotency.

When the user mutates their Clerk identity (adds an email, changes username), the settings page calls `POST /api/me/sync-from-clerk` to mirror the change into Postgres — including flipping `accountClaimedAt` when a guest adds a real email. Account deletion goes through `POST /api/me/delete`, which marks the row banned then calls Clerk's `deleteUser`.

**Do not add a Clerk webhook handler.** No public tunnel is required for local dev, and there is no race window between "Clerk created the user" and "Postgres caught up" because provisioning is synchronous on the request that needs the row.

Webhooks may be added back as a polish item in a later phase (Phase 7.5) once a stable production URL exists. The lazy provisioning will remain as a fallback. Both paths must use the same `externalRef` format for idempotency.

### Clerk dashboard settings — what's enforced in code, not in the dashboard

The Clerk plan we're on does NOT expose a configurable toggle for which actions require step-up reverification (`Configure → Restrictions` is missing the relevant control — searched dashboard via the command palette, no result). As a result, **username changes need their reverification flow handled in code, not in dashboard config.**

The settings page wraps `user.update({ username })` with Clerk's `useReverification()` hook. When Clerk's session policy demands a fresh credential check, the hook intercepts the error, displays Clerk's verification modal, and retries the update on success. If the dashboard ever exposes the toggle on a higher plan, drop the wrapper — but until then this is the canonical fix, not a fallback.

Code lives in `apps/web/src/components/settings-shell.tsx`.

## Balance changes: single source of truth

ALL changes to a user's `cashBalance` go through `applyBalanceChange()` in `apps/api/src/services/balance.ts`. This is non-negotiable.

```typescript
async function applyBalanceChange({
  userId: string,
  amountCents: bigint,         // positive credit, negative debit
  reason: TransactionReason,
  externalRef?: string | null,
  metadata?: Record<string, unknown>,
}): Promise<{ newBalanceCents: bigint }>
```

Requirements:
- Atomic Prisma `$transaction`
- Read user, check balance for debits, update balance, insert Transaction row — all in one transaction
- Idempotent via `externalRef` (Stripe events, signup bonuses, referral payouts all use this)
- Throws typed errors for: user not found, insufficient balance, banned user

Never write `prisma.user.update({ data: { cashBalance: { increment: X } } })` directly anywhere else in the codebase. Trade engines, claim flows, Stripe webhooks, admin tools — all use `applyBalanceChange()`. The Transaction audit log is then complete and trustworthy.

## Hard rules — never do these

- Never implement direct user-to-user money transfers. Daily capped gifts ($10/day, where $10 = 1000 cents) are okay; unrestricted transfers are not.
- Never use floating-point math for money. BigInt cents only.
- Never call Stripe directly from the client. All payment logic goes through the Fastify backend.
- Never use localStorage or sessionStorage for security-relevant state.
- Never deploy without explicit confirmation in the chat. Local builds and tests are fine. Pushing to prod requires me saying "deploy" or "ship it."
- Never bypass `applyBalanceChange()` for balance mutations.
- Never display monetary values without the `$` prefix and proper formatting.

## Testing philosophy

- Unit tests cover correctness (atomicity, idempotency, race conditions, math) — these run on every commit via CI
- Manual smoke tests at each phase boundary cover user-facing flows — 3-5 tests per phase, not exhaustive
- Time-based features (cooldowns, streaks, cleanup jobs) are tested via dev-only endpoints that simulate time travel: `/api/dev/age-account`, `/api/dev/reset-streak`, `/api/dev/run-guest-cleanup`. These are gated behind `NODE_ENV !== 'production'` and never reachable in prod.
- When unit tests pass, trust them. Don't manually re-verify logic that's already covered.
- High-stakes flows (balance mutations, account creation, payments) deserve manual verification before commit. Polish features (loading states, error pages) don't.

## Working with this codebase

- Before creating a new file, check if functionality already exists somewhere.
- Before adding a dependency, check if an existing package already provides what's needed.
- When in doubt about which package or app a piece of code belongs in, ask.
- When tests exist, run them after making changes. Do not declare work done if tests fail.
- After significant changes, run `pnpm typecheck` and `pnpm lint` and fix any errors before saying you're finished.
- When dealing with money or auth, default to the most paranoid implementation. The cost of getting these wrong is enormous; the cost of being slightly slower or more verbose is trivial.