# Stock Wars — Phase 1: Auth & User Accounts

## Mission
Wire up authentication, user accounts, and the no-signup guest account flow. Every endpoint in every future phase will depend on `req.user.id` resolving to a real User record. This phase makes that work end-to-end. Read `CLAUDE.md` for tech stack, conventions, and hard rules. Phase 0 is committed; build on top of it without re-scaffolding anything.

## Context
- Phase 0 already scaffolded the monorepo, Prisma schema, and Clerk middleware (gated on env keys)
- The `User` model already exists in `packages/db/prisma/schema.prisma` with most fields needed; this phase will add a few more
- Clerk dev keys are in `.env`; middleware activates automatically when keys match `pk_test_*` / `sk_test_*`
- The `STARTING_BALANCE_CENTS` constant (10,000 cash = 1,000,000 cents) is already in `packages/config`

## Critical Note: Clerk Anonymous Auth
Clerk does NOT have a native "anonymous account" toggle. We implement guest accounts ourselves using Clerk's Backend SDK to programmatically create users with generated credentials. The guest user gets a real Clerk session and a real User record in Postgres — they just don't know they have an account yet. They "claim" by adding email/password later, which upgrades the same record without losing data.

## Acceptance Criteria
- [ ] First-time visitors automatically get a guest Clerk account and a corresponding User record in Postgres
- [ ] Guest accounts have generated email (`guest_${id}@stockwars.app`), generated username (`trader_XXXX`), and random password (never shown to user)
- [ ] User records are flagged with `accountClaimedAt: null` for guests, set to claim timestamp when they add real email
- [ ] Webhook from Clerk → Fastify reliably syncs user lifecycle events to Postgres
- [ ] Authenticated middleware on Fastify loads the User record from Postgres on every request
- [ ] "Claim your account" flow upgrades a guest into an email-linked account WITHOUT losing data (same Postgres User row, same balance, same referralCode, same trade history)
- [ ] Day-2-only claim prompt: NO prompts on first session, show on session start day 2+ for unclaimed users, escalating dismissal logic
- [ ] Public profile pages render at `/u/:username` (server-rendered for SEO)
- [ ] Own profile page at `/profile` shows balance, stats, settings link
- [ ] Settings page allows username change, email claim, account deletion request, sign out
- [ ] Daily streak claim works atomically (no double-claim possible)
- [ ] Referral code is auto-generated for every user
- [ ] Referral redemption awards 5,000 cash to BOTH parties only after the new user completes their first trade (deferred trigger)
- [ ] All balance changes go through a single `applyBalanceChange()` service function that writes a Transaction audit log atomically
- [ ] Cleanup job deletes guest accounts inactive for 90 days

## Phase 1 Build Order

### 1. Schema Updates (packages/db)

Add the following fields to the `User` model in `schema.prisma`:

```prisma
firstSessionAt              DateTime?
lastSessionAt               DateTime?
claimPromptDismissedCount   Int       @default(0)
claimPromptLastShownAt      DateTime?
cosmeticUnlockedAt          DateTime?
engagementMilestones        Json      @default("{}")
```

Run `pnpm db:migrate` and name the migration `add_session_tracking`.

### 2. Clerk Configuration

Already done in dashboard:
- Email: sign-up with email + verify at sign-up + email verification code only
- Username: sign-up with username, require username, sign-in with username, no extended chars, 3-20 chars
- Password: sign-up with password, add password to account, Client Trust OFF
- First/last name: OFF
- Allow users to delete accounts: ON

Need to do:
- Set up Clerk webhook endpoint
- Subscribe to events: `user.created`, `user.updated`, `user.deleted`, `session.created`
- For local webhook testing, instructions for ngrok or Cloudflare Tunnel — pause and walk me through this when you get there
- Add `CLERK_WEBHOOK_SECRET=whsec_...` to `.env`

### 3. Backend: Guest Account Creation Endpoint

Create `apps/api/src/routes/auth.ts`:

`POST /api/auth/create-guest`
- Generates random ID for the guest
- Generates username `trader_${4-digit random}` — retry on collision (up to 5 retries, then increment digit count)
- Generates email `guest_${cuid}@stockwars.app`
- Generates strong random password (32+ chars, never returned to client)
- Calls Clerk Backend SDK `clerkClient.users.createUser({ emailAddress, username, password })`
- Returns Clerk session token to the client
- The webhook handler (next section) creates the corresponding User row in Postgres

### 4. Backend: Webhook Handler

Create `apps/api/src/routes/webhooks.ts`:

`POST /api/webhooks/clerk` — verifies Svix signature, dispatches by event type.

On `user.created`:
- Generate unique `referralCode`: 8 alphanumeric uppercase chars
- Detect guest by checking if email matches `guest_*@stockwars.app` pattern
- Create User row with:
  - `clerkId`, `username`, `email` from Clerk payload
  - `cashBalance: STARTING_BALANCE_CENTS`
  - `accountClaimedAt: null` if guest, or `now()` if real email
  - `firstSessionAt: now()`
  - `lastSessionAt: now()`
- Write Transaction audit row with reason `SIGNUP_BONUS`
- If `referredByUserId` is encoded in the user's `unsafeMetadata`, store it on the User but DO NOT pay out the bonus yet (wait for first trade)

On `user.updated`:
- If user newly added a real email (not `guest_*@stockwars.app`) and `accountClaimedAt` is null, set `accountClaimedAt: now()`
- Sync username if changed via Clerk

On `user.deleted`:
- Soft-delete User row (set `isBanned: true`, `banReason: 'self-deleted'`) — preserve trade history integrity

On `session.created`:
- Update `lastSessionAt: now()` on the User row
- If `firstSessionAt` is null, set it to now (safety; should already be set)

### 5. Backend: Auth Middleware

Create `apps/api/src/middleware/auth.ts`:

- Fastify hook that runs on all `/api/*` routes (except `/api/webhooks/*`, `/api/health`, `/api/auth/create-guest`)
- Extracts Clerk session token from cookie or `Authorization: Bearer` header
- Verifies token with Clerk SDK
- Loads User record from Postgres by `clerkId`
- Attaches `request.user` (typed `User` from `@stockwars/types`)
- If no session OR user not found in DB, return 401
- If user `isBanned`, return 403 with reason

`GET /api/me` returns current user's full record (sanitized — no `clerkId`, no internal fields)

### 6. Backend: Balance Service

Create `apps/api/src/services/balance.ts`:

This is the SINGLE source of truth for ALL balance changes throughout the entire app. Every future feature must use this function. No raw `$inc cashBalance` queries anywhere else.

```typescript
async function applyBalanceChange({
  userId: string,
  amountCents: bigint,         // positive credit, negative debit
  reason: TransactionReason,
  externalRef?: string | null,
  metadata?: Record<string, unknown>,
}): Promise<{ newBalanceCents: bigint }>
```

Implementation requirements:
- Atomic operation using Prisma `$transaction`
- Read user, check balance won't go negative for debits, update balance, insert Transaction row — all in one transaction
- If `externalRef` is provided and a Transaction with that `externalRef` already exists, return early (idempotency for webhooks/Stripe)
- Throw a typed error if user not found, balance insufficient, or user banned

Write unit tests in `apps/api/src/services/__tests__/balance.test.ts`:
- Concurrent debits of full balance: only one succeeds
- Idempotency: same `externalRef` twice = single Transaction row
- Negative balance prevented
- Banned user can't transact

### 7. Backend: Daily Streak Service

Create `apps/api/src/services/streak.ts`:

`claimDailyBonus(userId)` — atomic.

- Checks `lastDailyClaimAt` and `streakDays`
- If `lastDailyClaimAt` is null or > 48h ago: streak resets to 1
- If 24-48h ago: streak increments (`streakDays + 1`, capped at 7)
- If < 24h ago: throw `AlreadyClaimedError`
- Awards `DAILY_STREAK_REWARDS_CENTS[streakDays - 1]` via `applyBalanceChange` with reason `DAILY_BONUS`
- Updates `lastDailyClaimAt` and `streakDays`
- Day 7 also sets `cosmeticUnlockedAt: now()` (placeholder for future cosmetic reward)

Endpoint: `POST /api/me/claim-streak` returns `{ amountCents, streakDays, nextClaimAt }`

### 8. Backend: Session Tracking & Claim Prompt Logic

Create `apps/api/src/services/session.ts`:

`recordSessionStart(userId)`:
- Updates `lastSessionAt: now()`
- Returns whether the claim prompt should show this session

`shouldShowClaimPrompt(userId)`:
- Returns `false` if user is already claimed (`accountClaimedAt !== null`)
- Returns `false` if `firstSessionAt` is less than 24 hours ago (Day 1 of usage — NEVER prompt)
- If user has dismissed 0-3 times: show every session → return `true` if not yet shown this session
- If 4-6 dismissals: show every 2nd session
- If 7+ dismissals: show every 3rd session
- Reset frequency to "every session" if user has hit a milestone (made first trade, made first stock, hit a streak — engagement service handles this; check `engagementMilestones` JSON field)

`recordClaimPromptDismissed(userId)`:
- Increments `claimPromptDismissedCount`
- Sets `claimPromptLastShownAt: now()`

`recordClaimPromptShown(userId)`:
- Sets `claimPromptLastShownAt: now()`

Endpoints:
- `POST /api/me/session-start` — called by frontend at app load, returns `{ shouldShowClaimPrompt: boolean, balanceCents, username }`
- `POST /api/me/dismiss-claim-prompt` — frontend calls when user dismisses the modal

### 9. Backend: Engagement Tracking

Add to `apps/api/src/lib/engagement.ts`:

```typescript
async function recordEngagement(
  userId: string,
  kind: 'first_daily_claim' | 'first_trade' | 'first_stock_created' | 'first_leaderboard_appearance'
)
```

- Reads the User's `engagementMilestones` JSON
- If the kind is not yet recorded, sets it with current timestamp
- Updates the User row
- This is the field consulted by `shouldShowClaimPrompt` for milestone-based reset

Phase 1 only writes `first_daily_claim` (called from inside `claimDailyBonus`). Other phases will write the rest.

### 10. Backend: Guest Cleanup Job

Create `apps/api/src/jobs/cleanup-guests.ts`:

- Runs daily (use a simple `setInterval` for now, can move to proper cron later in Phase 8)
- Finds all User rows where `accountClaimedAt: null` AND `lastSessionAt < (now - 90 days)`
- For each one:
  - Calls Clerk Backend SDK `clerkClient.users.deleteUser(clerkId)` — this fires `user.deleted` webhook which marks the User as banned in Postgres for trade history preservation
  - Logs deletion to a simple log file or console
- Includes a dry-run mode (env var `CLEANUP_DRY_RUN=true`) for testing
- Add comments explaining the policy clearly

### 11. Frontend: Guest Account Bootstrap (apps/web)

On the marketing landing page (`/`), wire up the existing "Start Trading — No Signup" CTA:
- Click handler calls `POST /api/auth/create-guest`
- Backend returns Clerk session token
- Frontend uses `clerk.setActive({ session })` or equivalent to log the user in
- Redirect to `/app` (the authenticated landing route)

`/app` is the actual product home — for Phase 1, just show:
- "Welcome, {username}"
- Current balance (formatted with cents converted to display dollars/cash)
- "Claim today's bonus" button (calls `/api/me/claim-streak`)
- Streak indicator showing current streak day (1-7 with visual progress)

### 12. Frontend: Day-2 Claim Prompt Modal

On `/app` mount (and at every authenticated route), call `POST /api/me/session-start` once per session:

If response includes `shouldShowClaimPrompt: true`, show a modal:

```
Title: "Save your progress"
Body: "You've come back! Add an email to keep your portfolio safe across devices.
       
       Your balance: X cash
       Your stocks: Y created
       
       Guest accounts are deleted after 90 days of inactivity."

Buttons:
  [ Continue with Email ]   (opens Clerk's signup flow configured to add email/password to existing user)
  [ Continue with Google ]  (Clerk OAuth flow — adds Google to existing user)
  [ Maybe later ]           (calls /api/me/dismiss-claim-prompt, closes modal)
```

The Clerk signup component must be configured to ADD credentials to the current user, NOT create a new account. The webhook handles updating `accountClaimedAt` automatically when the email is added.

Style the modal using the design system (lime/midnight palette, Space Grotesk for title, Inter for body, 12-16px corner radius).

### 13. Frontend: Profile Pages

**Public profile** at `/u/[username]/page.tsx`:
- Server-rendered with `generateMetadata` for SEO (`<title>{username}'s Stock Wars Profile</title>`)
- Shows username, claim status (verified badge if claimed), account age, public stats placeholder ("0 stocks created, 0 trades made" — populated in future phases)
- Returns 404 if user not found or banned

**Own profile** at `/profile/page.tsx`:
- Authenticated only
- Shows balance, streakDays, referralCode, full referral URL with copy button
- "Settings" link to `/settings`
- "Sign out" button

**Settings** at `/settings/page.tsx`:
- Username change input (calls Clerk's `user.update({ username })`)
- "Claim your account" prompt if guest (links to Clerk's signup flow)
- Email change (only for already-claimed accounts)
- "Delete my account" link (triggers Clerk delete, which fires `user.deleted` webhook)

### 14. Referral System (plumbing only — payout deferred to Phase 2)

- Each User has `referralCode` set on signup (8 random uppercase alphanumeric)
- Public referral URL: `https://stockwars.app/r/[code]` redirects to `/` and stores the code in a cookie (`stockwars_referrer`)
- When user signs up (either as guest or with real email), the cookie is read and the referrer's userId is stored in the new user's `referredByUserId` field via Clerk's `unsafeMetadata`
- The 5,000 cash bonus is NOT paid out yet — it's a flag
- Phase 2 (when trading exists) will pay out the bonus on first trade completion

### 15. Tests

- Unit tests for `applyBalanceChange` (concurrency, idempotency, ban check, negative prevention)
- Unit tests for `claimDailyBonus` (24h cooldown, streak math, atomic claim)
- Unit tests for `shouldShowClaimPrompt` (Day 1 returns false, Day 2+ returns true, dismissal logic, milestone reset)
- Integration test: simulate webhook payloads for `user.created`, `user.updated`, `user.deleted`, verify Postgres state
- E2E test (optional but valued): visit `/`, click guest CTA, verify redirect to `/app` with balance shown, verify no claim prompt on Day 1

### 16. Final Checks

After all of the above:
- Run `pnpm typecheck` — must pass
- Run `pnpm lint` — must pass
- Run `pnpm test` — must pass
- Manual test: full guest signup flow, claim daily bonus, sign out, sign back in, verify session persists
- Manual test: simulate Day 2 by manipulating `firstSessionAt` in DB, verify claim prompt shows
- Commit: `git commit -m "Phase 1: auth, accounts, balance service, streaks, guest flow"`
- Push: `git push`

## What's Explicitly OUT of Phase 1
- Stock creation, trading, holdings, charts (Phase 2)
- Per-stock comments (Phase 2)
- Leaderboards (Phase 4)
- Stripe payments (Phase 7)
- Push notifications (Phase 8)
- Mobile auth (Phase 9 — different SDK)
- Apple sign-in (Phase 9, when mobile launches)
- Discord/Facebook/other social providers

## Hard Rules
- TypeScript strict mode. No `any`. No `@ts-ignore` without explanation.
- Every monetary value in `BigInt` cents.
- Every balance change MUST go through `applyBalanceChange()`. No raw `$inc cashBalance` anywhere else.
- Atomic DB ops only. No read-modify-write.
- Never deploy without explicit confirmation.
- No direct user-to-user money transfers (Phase 1 doesn't touch this; just confirming).
- Day 1 of any user's experience: NEVER show the claim prompt. First session is sacred.

## Working Style
- Walk me through what you're building as you go
- When you hit a decision not covered above, ask before guessing
- For Clerk webhook local dev, you'll need to set up a tunnel — pause and walk me through this when you get there
- Run tests after each major piece. Don't declare done until tests pass and `pnpm typecheck` and `pnpm lint` are clean

## Done Definition
Phase 1 is complete when:
1. Visit localhost:3000, click "Start Trading — No Signup", be redirected to `/app`, see my username (`trader_XXXX`), see my balance (10,000 cash), claim my daily streak bonus
2. After clicking claim, balance increases, streak increments, cooldown prevents double-claim
3. Visit `/u/trader_XXXX` and see my public profile (server-rendered, viewable in incognito)
4. Visit `/settings` and add an email to "claim" my account, after which `/u/trader_XXXX` shows a verified badge
5. Day 1: NO claim prompt appears
6. Day 2 (after manipulating `firstSessionAt`): claim prompt appears once per session, dismissable
7. All Phase 1 tests pass
8. CI workflow passes on the commit
9. Pushed to GitHub: "Phase 1: auth, accounts, balance service, streaks, guest flow"
