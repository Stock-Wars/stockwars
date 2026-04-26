# Stock Wars — Project Context for Claude Code

## What this project is
Stock Wars is a social game where users create stocks of anything (memes, friends, inside jokes), trade them with each other, and compete on leaderboards. Target audience is teens 13+. Web product launches first, mobile (React Native) follows.

Domain: stockwars.app
Email: support@stockwars.app
Fake currency: Use $ to simulate real money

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
- Mono (prices, tickers, numerics): JetBrains Mono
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

## Pricing engine

This is an AMM bonding curve, not an order book. Do not implement order book matching.

Formula: `y = TOTAL_SUPPLY - (TOTAL_SUPPLY × VIRTUAL_RESERVE) / (VIRTUAL_RESERVE + x)`

- `TOTAL_SUPPLY` = 1,000,000 (1M shares per stock, whole numbers only)
- `VIRTUAL_RESERVE` = 30,000 (controls curve steepness)
- `x` = total cash spent on the stock (cumulative)
- `y` = total shares bought out of supply

Per-stock state in DB: `cashIn` (BigInt) and `sharesOut` (BigInt). Everything else (current price, market cap, % change) is calculated from these two values. Never store derived values as state.

## Auth: lazy user provisioning, not webhooks

Stock Wars does NOT use Clerk webhooks for user lifecycle events. Instead, the
auth middleware lazily creates the Postgres `User` row the first time it sees
a Clerk session whose `clerkId` isn't in our DB. The flow:

1. Frontend calls `POST /api/auth/create-guest` → API uses Clerk Backend SDK
   to create the Clerk user, returns a sign-in ticket.
2. Frontend exchanges the ticket via Clerk's `signIn.create({ strategy: 'ticket' })`,
   then `setActive`, then navigates.
3. First authenticated API request hits the auth middleware. It verifies the
   JWT, sees no Postgres `User`, calls `provisionUserFromClerk(clerkId)` which
   pulls the username/email from the Clerk Backend SDK, creates the `User` row
   with `cashBalance: STARTING_BALANCE_CENTS`, and writes a `SIGNUP_BONUS`
   `Transaction` row with `externalRef: clerk:user.created:<clerkId>` for
   idempotency.

When the user mutates their Clerk identity (adds an email, changes username),
the settings page calls `POST /api/me/sync-from-clerk` to mirror the change
into Postgres — including flipping `accountClaimedAt` when a guest adds a
real email. Account deletion goes through `POST /api/me/delete`, which marks
the row banned then calls Clerk's `deleteUser`.

**Do not add a Clerk webhook handler.** No public tunnel is required for local
dev, and there is no race window between "Clerk created the user" and "Postgres
caught up" because provisioning is synchronous on the request that needs the
row.

## Hard rules — never do these

- Never implement direct user-to-user money transfers. Daily capped gifts (1k cash/day) are okay; unrestricted transfers are not.
- Never use floating-point math for money.
- Never call Stripe directly from the client. All payment logic goes through the Fastify backend.
- Never use localStorage or sessionStorage for security-relevant state.
- Never deploy without explicit confirmation in the chat. Local builds and tests are fine. Pushing to prod requires me saying "deploy" or "ship it."

## Working with this codebase

- Before creating a new file, check if functionality already exists somewhere.
- Before adding a dependency, check if an existing package already provides what's needed.
- When in doubt about which package or app a piece of code belongs in, ask.
- When tests exist, run them after making changes. Do not declare work done if tests fail.
- After significant changes, run `pnpm typecheck` and `pnpm lint` and fix any errors before saying you're finished.
```