# Stock Wars perf investigation — Phase 1 instrumentation

This doc covers ONLY the measurement we just added. No behavior changed. Read
this, run the trade flows and slow page nav described at the bottom, then paste
the log output back so we can move to Phase 2 (analysis & proposal).

## What was added

### Backend — trade hot path

`apps/api/src/services/trades.ts`

Both `executeBuy` and `executeSell` now run every internal step through a
local `TradeTimer`. At the end of a successful trade we emit a single line:

```
[trade-perf] {"tradeId":"trade_…","side":"BUY","totalMs":…,"vipMs":…,"readMs":…,"calcMs":…,"balanceMs":…,"feeTxMs":…,"curveMs":…,"holdingsMs":…,"tradeMs":…,"priceHistoryMs":…,"windowMs":…,"referralMs":…,"engagementMs":…,"notifyMs":…,"txMs":…,"socketMs":…,"badgesMs":…}
```

Bucket definitions:

| key             | what it measures                                                     |
| --------------- | -------------------------------------------------------------------- |
| `totalMs`       | wall clock from start of `executeBuy`/`executeSell` to its return    |
| `vipMs`         | `isVip()` lookup before the transaction                              |
| `txMs`          | the whole `prisma.$transaction(...)` block                           |
| `readMs`        | `Promise.all([stock, user, holding])` + clan-access check inside tx  |
| `calcMs`        | pure JS bonding-curve / fee / share math (no awaits)                 |
| `balanceMs`     | `applyBalanceChange()` (debit on buy, credit on sell)                |
| `feeTxMs`       | the `Transaction` row insert for the platform fee                    |
| `curveMs`       | the single combined `stock.update({ cashIn, sharesOut, … })`         |
| `holdingsMs`    | the holding upsert / delete                                          |
| `tradeMs`       | the `Trade` row insert                                               |
| `priceHistoryMs`| `priceHistory.create(...)`                                           |
| `windowMs`      | `StockTradeWindow` upsert (trending bucket)                          |
| `realizedPnlMs` | (SELL only) the `RealizedPnl` row insert                             |
| `referralMs`    | `maybePayReferralBonus(...)` — usually near 0 after first trade      |
| `engagementMs`  | `recordEngagement(user.id, 'first_trade', tx)`                       |
| `notifyMs`      | `notifyTradeOnYourStock(...)` — creator notification fan-out         |
| `replayMs`      | (only on replays) idempotency-key dedupe lookup                      |
| `socketMs`      | the synchronous portion of post-tx socket fan-out + deferred kicks   |
| `badgesMs`      | `applyPostTradeBadges()` — currently awaited, blocks the response    |

Note: `txMs` should be approximately the sum of every per-write bucket plus
the Serializable retry overhead. The actual `broadcastStockUpdate` is
`deferPostTrade`'d (its DB read fires AFTER the HTTP response is sent), so it
does NOT show up in any timing here — that's intentional.

### Backend — handler-level (trade + slow routes)

`apps/api/src/server.ts`

We added an `onRequest`/`onResponse` hook pair. On every authed `/api/*`
response whose route matches the perf-relevant list, the Fastify pino logger
emits:

```
[handler-perf] { perf: "handler", method, url, statusCode, totalMs, authMs }
```

Routes whitelisted:

- `POST /api/stocks/:id/buy` + `POST /api/stocks/:id/sell`
- `GET /api/me/portfolio`
- `GET /api/leaderboards/*` (traders, creators, stocks, clans)
- `GET /api/public/users/*` (the profile / user-stocks / user-trades reads)

`authMs` is captured separately inside the auth preHandler so we can see how
much of `totalMs` was JWT verify + Postgres user lookup (+ lazy provisioning
on first request after Clerk signup) vs the actual route handler.

Correlating the two logs on the trade path: the `[handler-perf]` `totalMs`
is the trade route's full handler duration; subtract the `[trade-perf]`
`totalMs` to get framework/serialization overhead.

### Backend — Prisma query logging

`packages/db/src/index.ts`

`PrismaClient` is now constructed with `log: ['query', 'warn', 'error']`
when `NODE_ENV === 'development'` (was `['warn', 'error']`). Every query
prints to stdout with its parameters and duration — confirm against the
`[trade-perf]` bucket totals so we know which Prisma calls correspond to
which step. Production is untouched (`['error']` only).

### Frontend — trade mutation

`apps/web/src/components/stock-detail-shell.tsx` (TradePanel.submit)

Three `performance.measure` spans + a grouped console log per submit:

```
[trade-perf-fe] {
  tradeId, side, ticker,
  clickToRequestMs,      // submit handler entry → just before fetch
  requestToResponseMs,   // fetch dispatch → response received
  responseToReflectedMs, // response received → state updates + reload() done
  totalMs
}
```

The intermediate `performance.mark` and `performance.measure` entries are
kept in the perf buffer too, so DevTools' Performance panel picks them up
under their `trade-<uuid8>:*` names.

### Frontend — page navigation

`apps/web/src/components/providers/web-vitals-reporter.tsx` (mounted from
`apps/web/src/app/layout.tsx`)

Uses Next.js's built-in `useReportWebVitals` to log every metric:

```
[nav-perf] { name, value, id, label, navigationType }
```

The relevant ones for page-transition latency are the Next.js custom
metrics (`label: "custom"`):

- `Next.js-hydration` — first hydration time for the root client component
- `Next.js-route-change-to-render` — time from a route change starting until
  the new route's first render commits

Core Web Vitals (`LCP`, `CLS`, `INP`, `FCP`, `TTFB`) come through with
`label: "web-vital"`.

## How to read the logs together

For a single trade:

1. Find the `[trade-perf-fe]` entry in the browser console — it captures
   what the USER experienced.
2. Match the `tradeId` to the `[trade-perf]` line in the API server log —
   that's the in-service breakdown.
3. The same trade also has a `[handler-perf]` line at the route boundary —
   subtract `[trade-perf].totalMs` from `[handler-perf].totalMs` to see
   framework overhead (Fastify routing, Zod parse, response serialization).
4. Subtract `[handler-perf].totalMs` from `[trade-perf-fe].requestToResponseMs`
   to get network + Clerk roundtrip overhead.

For a slow page:

1. Look at `[nav-perf]` entries with `name === 'Next.js-route-change-to-render'`
   for the perceived transition time.
2. Look at each `[handler-perf]` line for the API calls the new route
   fired. Add their `totalMs` values to estimate the API-bound portion of
   the transition.

## What to run

In a dev environment (`pnpm dev` at the repo root):

1. **Trade flow** — execute ~10 trades total. Mix:
   - 3-4 buys on a low-volume stock (one with little cashIn so the curve
     math is dominant)
   - 3-4 buys on a high-volume stock (one approaching the listing threshold
     so we hit any "did the holdings table get big?" hotspots)
   - 2-3 sells (preferably partial sells on a stock with cost basis history)
   - At least one trade where you watch DevTools "Performance" panel during
     the click — the marks are in the buffer
2. **Slow page nav** — navigate to each of these 3+ times each, from
   different starting routes, ideally with cold (hard refresh) and warm
   (in-app `<Link>` click) variants:
   - `/leaderboards` (try each tab — traders / creators / stocks / clans)
   - `/portfolio`
   - A user profile page `/u/<some-username>`
3. **Paste back**:
   - The API server's stdout for the run (greppable by `[trade-perf]` and
     `[handler-perf]`)
   - The browser console output for the same run (greppable by
     `[trade-perf-fe]` and `[nav-perf]`)

Confirm with us if any of the three "slow pages" felt FAST during this run
— if so, swap them out before we proceed to Phase 2.

## What was NOT changed

- No optimizations.
- No new dependencies.
- No deploys, no migrations, no config changes outside what's listed above.
- Public API surface is identical: `ExecuteTradeResult`, all routes,
  response payloads.
- All 23 existing trade tests still pass (verified locally).
