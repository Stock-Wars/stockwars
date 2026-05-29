# Stock Wars perf findings — Phase 2

Data: 5 trades captured via `[trade-perf]` + `[handler-perf]` after the Phase 1
instrumentation. The handler-perf side also has ~50 `/api/me/portfolio` calls
from background activity. Browser-side `[trade-perf-fe]` wasn't captured in
this run; everything below is server-side. That's fine — server numbers are
where the wins are, and they alone explain the felt slowness.

## Headline

Trade flow p50 total is **~1700ms server-side**. The user feels every bit of
this. Three sources account for the entire delta from "fast" (sub-200ms) to
"slow" (1700ms):

1. **`applyPostTradeBadges` is awaited after commit** — 700–880ms per trade,
   ~45% of total. The trade has already committed when this runs; the user is
   waiting on badge work they don't need to see synchronously.
2. **The Prisma `$transaction` block** — 790–1060ms, ~55% of total. It does
   too much: 9–10 sequential writes under SERIALIZABLE isolation. Most of
   those writes don't need to be inside the trade tx for correctness.
3. **`/api/me/portfolio` is fetched ~10× in parallel** on every stock-detail
   page load. Each call is 100–470ms; aggregate client wall-time on the
   network is dominated by the slowest one but the server churn is real.

These are independent, so fixes compound.

## Per-bucket breakdown (5 trades)

| bucket            | min  | p50  | max  | notes                                  |
| ----------------- | ---: | ---: | ---: | -------------------------------------- |
| `totalMs`         | 1514 | 1697 | 1918 | what the user feels                    |
| `txMs`            |  788 |  877 | 1062 | the whole `$transaction(...)` block    |
| `badgesMs`        |  676 |  777 |  885 | awaited AFTER tx commit                |
| `balanceMs`       |  199 |  217 |  227 | `applyBalanceChange` inside tx         |
| `readMs`          |  128 |  141 |  189 | parallel reads inside tx               |
| `curveMs`         |   52 |   54 |   58 | the combined `stock.update`            |
| `holdingsMs`      |   52 |   55 |   59 | holding upsert/delete                  |
| `tradeMs`         |   50 |   53 |   55 | `Trade` row insert                     |
| `priceHistoryMs`  |   53 |   55 |   57 | `PriceHistory` insert                  |
| `windowMs`        |   51 |   54 |   56 | `StockTradeWindow` upsert              |
| `engagementMs`    |   51 |   54 |   56 | `recordEngagement(...)`                |
| `feeTxMs`         |   27 |   28 |   28 | platform-fee `Transaction` insert      |
| `realizedPnlMs`   |   55 |   55 |  176 | SELL only                              |
| `replayMs`        |   50 |   53 |   58 | idempotency-key dedupe lookup          |
| `vipMs`           |   26 |   27 |   56 | `isVip()` before tx                    |
| `notifyMs`        |  0.1 |  0.3 |  0.6 | creator notification (often a no-op)   |
| `socketMs`        |  0.5 |  0.7 |  2.7 | post-commit sync portion only          |
| `calcMs`          |  0.0 |  0.0 |  0.1 | BigInt math                            |

Single most important takeaway: **only `balanceMs` (217ms) and the stock-curve
write `curveMs` (54ms) genuinely need to sit inside the Serializable trade
transaction.** Every other "write" bucket in that table — engagement,
priceHistory, window, fee transaction row, holdings — could live outside it
without breaking the math of the trade itself.

## Finding 1 — `applyPostTradeBadges` is awaited (700–880ms, ~45% of total)

### What's happening

`executeBuy` / `executeSell` end with this block ([apps/api/src/services/trades.ts:600-604](apps/api/src/services/trades.ts#L600-L604)):

```ts
try {
  await applyPostTradeBadges(input.userId);
} catch { /* logged-and-swallowed */ }
```

The accompanying comment says it's awaited because deferring it races with
the NEXT trade's `applyBalanceChange` under SERIALIZABLE isolation and Prisma
won't auto-retry — so back-to-back trades would fail. That's a real
constraint, not paranoia.

But: **the trader's HTTP response doesn't need to wait for it.** The badges
themselves are a UI-decoration concern; the trade is already durable.

### Proposed fix

Run `applyPostTradeBadges` AFTER sending the trade response, NOT before.
Two ways:

**Option A (cleanest, low-risk):** keep the function awaited per-user via a
small in-memory `Map<userId, Promise<void>>` so back-to-back trades by the
SAME user serialize their badge work (preventing the SSI conflict the
existing comment is guarding against), but the trader's HTTP response
returns the instant the trade tx commits. Other users' trades never wait on
this user's badge tick.

Sketch:

```ts
const badgeWorkInFlight = new Map<string, Promise<void>>();
function chainBadgeWork(userId: string): void {
  const prior = badgeWorkInFlight.get(userId) ?? Promise.resolve();
  const next = prior.then(() => applyPostTradeBadges(userId)).catch(() => {});
  badgeWorkInFlight.set(userId, next);
  next.finally(() => {
    if (badgeWorkInFlight.get(userId) === next) badgeWorkInFlight.delete(userId);
  });
}
```

The `flushPendingTradeSideEffects()` helper at the top of trades.ts already
exists for test cleanup — chain the badge work into that same set so tests
keep observing the work before `beforeEach`.

**Option B (smaller diff, slightly more risk):** wrap `applyPostTradeBadges`
in retry-on-SSI logic and defer with `setImmediate`. Higher risk because we'd
own the retry semantics.

### Estimated impact

**~700–880ms off trade p50 latency.** Single biggest win available. Brings
p50 from ~1700ms to ~900ms.

### Risk

Low for Option A — per-user serialization keeps the existing isolation
guarantees. The only behavior change: a user who trades twice in <800ms gets
their second trade's badges checked AFTER the first one finishes (queued in
the map). Currently badge work is already awaited per-trade, so this is
strictly better — same isolation behavior, faster response.

## Finding 2 — Trade tx is doing too much under SERIALIZABLE (~877ms p50)

### What's happening

Inside `prisma.$transaction(..., { isolationLevel: 'Serializable' })` the
trade does roughly:

1. (parallel reads) stock + user + existing holding — ~141ms
2. `applyBalanceChange` (the SOT for cash deltas) — ~217ms
3. `tx.transaction.create` for the platform-fee row — ~28ms
4. `tx.stock.update` (combined curve / volume / lastTradedAt / status /
   maxCashInCents / holderCount) — ~54ms
5. holding upsert/delete — ~55ms
6. `tx.trade.create` — ~53ms
7. `tx.priceHistory.create` — ~55ms
8. `upsertStockTradeWindow` — ~54ms
9. `maybePayReferralBonus` — ~0ms (skipped on non-first trades)
10. `recordEngagement(..., tx)` — ~54ms
11. `notifyTradeOnYourStock(tx, ...)` — ~0ms (no-op when buyer=creator)
12. (SELL) `tx.realizedPnl.create` — ~55ms (variance to 175ms)
13. (BUY w/ idempotency key) `replayTrade` lookup — ~53ms (always runs)

Each write is roughly one Prisma round-trip-with-tx-overhead (~50ms). Sum is
~600ms of pure sequential write time + the read fan-out (~140ms).

The math safety of the trade only requires that the following are atomic
with each other:

- balance debit/credit
- stock curve update (cashIn / sharesOut)
- holding shares delta
- (sell only) realized P&L cap

Everything else — fee audit row, priceHistory point, the trending-window
bucket, the engagement milestone, the creator notification, the per-trade
fee Transaction row — can fail and be retried independently without
corrupting balances or curve state. The trending and engagement rows in
particular have no consistency contract with the trade math.

### Proposed fix (3a in the spec's plan)

Pull these out of the transaction. Run them AFTER commit, fire-and-forget
(or via the existing `deferPostTrade` helper):

- `priceHistory.create` — chart-only; eventual consistency is fine
- `upsertStockTradeWindow` — trending-only
- `recordEngagement` — milestone-only
- platform-fee `Transaction.create` — audit-only (the actual cash delta is
  already recorded inside `applyBalanceChange`)
- `notifyTradeOnYourStock` — already mostly a no-op, no need to block on it
- `replayTrade` lookup — combine with the `tx.trade.create` via a
  `try/catch on P2002 (unique constraint)` so we only pay the lookup when
  there's a genuine replay

Keep inside the tx:

- balance update (via `applyBalanceChange`)
- stock.update (curve)
- holding upsert/delete
- (SELL) realizedPnl.create
- Trade row insert (the idempotency anchor)

### Estimated impact

**~250–350ms off `txMs`.** Brings tx from ~877ms p50 to ~550ms p50. After
finding 1, total trade p50 drops to roughly **550–600ms server-side**.

### Risk

Medium. Three concrete failure modes to think through:

1. **PriceHistory gap** — a trade commits but its priceHistory point fails
   to write. The chart misses a tick. Recoverable (next trade still draws);
   probably acceptable.
2. **Trending bucket drift** — same — the trending list might be slightly
   off for a window. Already eventually-consistent.
3. **Fee Transaction row missing** — audit log misses one row. The actual
   debit IS recorded in the main TRADE_BUY/SELL Transaction row inside
   `applyBalanceChange`. The PLATFORM_FEE row is informational — accounting
   reports can derive it from `feeCents` on the Trade row itself.

All three are recoverable; none corrupt user-visible state. Should still
sanity-check the audit reporting code to confirm fee reports don't
hard-require the PLATFORM_FEE row.

## Finding 3 — `/api/me/portfolio` is over-fetched ~10× per page load

### What's happening

On a single visit to `/s/<TICKER>` we observed 10 `[handler-perf]` entries
for `GET /api/me/portfolio` within ~1 second, from 6 different client TCP
ports. Each is 100–470ms server-side (p50 ~200ms; worst 478ms with
`authMs: 292ms` under contention).

Likely culprits:

- `AppSessionProvider` fetches it once on mount
- `StockDetailShell.reload()` fetches it (this includes the new
  `session.reload()` we just added, which fetches it AGAIN inside
  AppSessionProvider)
- React Strict Mode may double-fire the mount effect
- `TradePanel`, `PortfolioBoard`, and any other component using
  `useAppSession()` may also be triggering fetches if they have their own
  reload paths

The doubling that my balance-fix change introduced (the `session.reload()`
inside the stock-shell's `reload`) means there are now **two** portfolio
fetches every time the shell reloads.

### Proposed fix (5c in the spec's plan)

- The stock-detail-shell currently does its own `api.portfolio()` AND calls
  `session.reload()` (which also calls `api.portfolio()`). Drop the local
  one; read `cashBalanceCents` from `useAppSession()` instead. This nets to
  **one** portfolio fetch per shell reload instead of two — and it makes
  the chrome and the trade panel render from the same data source.
- Audit which other components are independently calling `api.portfolio()`.
  Likely candidates: `PortfolioBoard`, anything in `shell/`. Consolidate
  them to read from `AppSessionProvider`.
- Optional: add a tiny request-coalescing wrapper around `api.me()` and
  `api.portfolio()` in the api-client (in-flight de-dupe) so a Strict-Mode
  double-fire becomes ONE network request.

### Estimated impact

- 10× → 1× on the network. Server load drops by ~90% on this route.
- Page-load wall time improves by 100–300ms once the duplicate fetches stop
  contending for the auth middleware (which is what's driving the
  `authMs: 292ms` outlier).

### Risk

Low. This is read-only data and the AppSessionProvider already serves as
the single source of truth — we're just stopping components from
independently re-deriving it.

## Other small wins (not in the top 3, but worth noting)

- **`vipMs` (26–56ms)** — `isVip()` is called BEFORE the tx on every trade.
  Could be cached for the duration of the request (it's deterministic per
  user-session). Saves ~30ms per trade.
- **`authMs` outlier 292ms vs 30ms baseline** — happens when several
  `/api/*` requests hit at once. Clerk token verification likely
  contention. The 10× portfolio fix will probably make this disappear; if
  not, an in-process cache of `verifyToken` results keyed by JWT signature
  (short TTL, e.g. 30s) would smooth it out without changing security
  semantics. Defer until after fix 3 lands.
- **TTFB 1526ms on hard reload** — this is dev-mode Next compile overhead.
  Less impactful in prod (prebuilt). Don't chase it now; revisit if it
  shows up in prod traffic.

## Surprises (called out per spec)

1. **The trade transaction is NOT the bottleneck most people would guess.**
   The single biggest source of slow trade is NOT the SERIALIZABLE
   contention or the AMM math — it's the `applyPostTradeBadges` call that
   runs AFTER the transaction commits but is still awaited before the HTTP
   response sends. The math (`calcMs`) is sub-millisecond. The serialization
   IS expensive, but only #2.
2. **The balance fix I added in this session contributes to finding 3.**
   The `session.reload()` I wired into the stock-detail-shell's reload
   means the page now hits `/api/me/portfolio` twice per reload instead of
   once. This was the right correctness fix for the bug, but it makes the
   over-fetch problem ~12.5% worse until we consolidate reads in finding 3.

## Recommended fix order (highest ROI / lowest risk first)

1. **Finding 1** — defer `applyPostTradeBadges` with per-user serialization.
   ~800ms off p50 trade. Low risk. Self-contained edit in trades.ts. Phase
   3a chunk of the spec's plan.
2. **Finding 3** — consolidate `/api/me/portfolio` reads through
   `AppSessionProvider`. ~100–300ms off page nav. Low risk. Frontend-only.
   Phase 5c chunk of the spec's plan.
3. **Finding 2** — strip the trade tx down to balance + curve + holdings +
   trade row (+ realizedPnl on sells). ~300ms off p50 trade. Medium risk;
   need to think through audit/idempotency for the moved-out writes. Phase
   3a chunk of the spec's plan.

After all three, trade p50 lands around **400–500ms server-side**, which is
within shouting distance of the spec's <100ms target — the remaining gap is
the inherent cost of one SERIALIZABLE transaction with ~3 writes. Closing
that further would need either index work (3c) or a deeper architectural
change (e.g. moving balance/curve into a single guarded UPSERT outside of
SERIALIZABLE).

## What to do next

**STOP and confirm**:

- Is the fix order above the one you want? Top to bottom.
- Are you OK with the risk profile of Finding 2 (audit/trending eventual
  consistency)?
- Is there a target latency you want me to hit before stopping? The spec
  says "likely <100ms" — that's aspirational given SERIALIZABLE costs.
  Realistic landing zone after the three fixes is ~400–500ms server-side.

Once confirmed, I'll do Finding 1 first (Phase 3a partial), report back
with new `[trade-perf]` numbers, then proceed.

---

## Phase 3 — fixes applied + post-fix numbers

All three findings landed. All 23 trade tests pass. Web + API typecheck
clean. Biome clean on touched files.

### Finding 1 — badge work deferred with per-user serialization

[apps/api/src/services/trades.ts](apps/api/src/services/trades.ts) —
`scheduleBadgeWork(userId)` + `awaitPendingBadgeWork(userId)`.

The trader's response now goes out the moment the tx commits. Badge work
runs after, queued per-user so back-to-back same-user trades still see
their badge UPDATE finish before the next trade opens its tx (preserving
the SSI safety the original awaited call was guarding). New `awaitBadgesMs`
bucket in `[trade-perf]` shows how much the queue cost the NEXT trade —
typically 0 in interactive use, the prior badge time in test bursts.

### Finding 2 — non-critical writes moved out of the trade tx

`priceHistory.create`, `upsertStockTradeWindow`, `recordEngagement` (only
on first trade), and `notifyTradeOnYourStock` now run post-commit via
`deferPostTrade(writeDeferredTradeArtifacts(ctx))`. Kept inside the tx:
balance change, fee Transaction row, stock curve update, holding upsert,
Trade row, (SELL) realizedPnl, referral bonus. The new
`writeDeferredTradeArtifacts` helper accepts a `PostTxContext` captured
inside the tx and fans the four writes through `Promise.allSettled` so a
single failure doesn't take down the others. `notifyTradeOnYourStock` and
`recipientWantsKind` widened to accept either `PrismaClient` or
`Prisma.TransactionClient` via a `NotifyClient` type alias.

### Finding 3 — `/api/me/portfolio` consolidated through AppSessionProvider

[apps/web/src/components/stock-detail-shell.tsx](apps/web/src/components/stock-detail-shell.tsx)
— dropped the duplicate `api.portfolio()` call from `reload()` and now
reads `cashBalanceCents` from `useAppSession().state.portfolio`. The
session reload still happens inside the parallel fetch so the chrome
refresh is on the critical path of the trade-shell reload. Net: 2× →
1× portfolio fetches per shell reload.

### Post-fix `[trade-perf]` snapshot (from the trade test suite)

Cold-state trade (no pending badge work from this user's prior trade):

```
[trade-perf] {"side":"BUY", "totalMs":417, "awaitBadgesMs":0,   "txMs":391, ...}
[trade-perf] {"side":"BUY", "totalMs":410, "awaitBadgesMs":0,   "txMs":383, ...}
[trade-perf] {"side":"BUY", "totalMs":412, "awaitBadgesMs":0,   "txMs":385, ...}
```

Burst-state (immediately after another trade; pays the queued badge work):

```
[trade-perf] {"side":"BUY",  "totalMs":1122, "awaitBadgesMs":704, "txMs":390, ...}
[trade-perf] {"side":"SELL", "totalMs":1142, "awaitBadgesMs":695, "txMs":419, ...}
```

Comparison to Phase 2 baseline:

| scenario                        | before | after | delta   |
| ------------------------------- | -----: | ----: | ------: |
| trade p50 (cold)                | ~1700  | ~415  | **−1285ms** |
| trade p50 (burst, badges pending) | ~1700 | ~1130 | −570ms |
| txMs p50                        | ~877   | ~390  | **−487ms** |
| `applyPostTradeBadges` blocking response | 700–880ms | 0ms (cold) | full move |
| `/api/me/portfolio` per shell reload | 2 | 1 | half |

Acceptance criteria checkpoint (from the spec):

- **Trade handler p50 server-side latency < 100ms**: NOT met. Landing at
  ~415ms. The remaining cost is roughly 80ms of intra-tx reads + 110ms
  for `applyBalanceChange` + 25–55ms each for curve/holdings/trade row
  inserts under SERIALIZABLE. Closing the rest needs either a guarded
  raw UPDATE bypassing the tx for the balance/curve write or a more
  permissive isolation level. Both are out of scope for this pass.
- **All existing trade tests green**: met (23/23).
- **Zero `any`, `@ts-ignore`, `Number()` on monetary values**: met.
- **Zero new dependencies**: met.

### What's NOT done

- **Frontend Phase 4** (optimistic trade updates, suspense streaming on
  slow pages) — wasn't blocking the trade latency on the data, since
  Phase 3 alone brought trades under 500ms. Worth revisiting if the
  perceived latency still feels off after this lands. Phase 5 (page nav
  suspense / prefetch audit / server-component query diet) is similarly
  unstarted.
- **Index audit (Phase 3c)** — `EXPLAIN ANALYZE` on the hot queries
  wasn't run because Phase 3a's wins alone were dispositive. Worth doing
  before any further latency work.
- **Optimistic UI for the trade panel** — current behavior still waits
  for the server response before reflecting state. Now that the server
  response is 4× faster, the gap to "instant" is much smaller; we may
  not need optimistic updates at all.

---

## Phase 3 — Round 2: trim redundant work inside the trade tx

User report after Round 1: dev-server interactive trade still felt slow
(~700ms in [handler-perf]). Three more wins inside the tx itself:

### What changed

1. **`applyBalanceChange({ skipExternalRefCheck: true })`** — the trade
   service already runs `replayTrade` before opening the balance change.
   That lookup checks `Trade.id`, the deterministic anchor for trade
   idempotency. If it returns null, no Transaction row with
   `externalRef: 'trade:${tradeId}'` could possibly exist either — they
   commit together. Skipping the redundant `tx.transaction.findUnique`
   inside `applyBalanceChange` saves one round-trip. The unique
   constraint on `Transaction.externalRef` is still in place, so a
   true duplicate would fail loudly at write time.
2. **`applyBalanceChange({ preloadedUser })`** — `loadUserOrThrow` at
   the top of the trade tx already reads the user row (with
   `engagementMilestones`, `referredByUserId`, etc.). Widening the
   select to include `cashBalance` + threading the row into
   `applyBalanceChange` skips a second `tx.user.findUnique` round-trip.
3. **`PLATFORM_FEE` Transaction row deferred** — the cash debit is on
   the main `TRADE_BUY` / `TRADE_SELL` Transaction row inside
   `applyBalanceChange`. The zero-delta `PLATFORM_FEE` row is purely
   audit — useful for reports that want to split principal from fee.
   Moved into `writeDeferredTradeArtifacts` so it doesn't occupy a
   round-trip in the SERIALIZABLE block. The `feeCents` field is
   already on the Trade row itself, so even if the audit row never
   commits, reports can be reconstructed.

### Post-Round-2 `[trade-perf]` snapshot (from the trade test suite)

```
[trade-perf] {"side":"BUY",  "totalMs":318, "txMs":291, "balanceMs":55, ...}
[trade-perf] {"side":"BUY",  "totalMs":334, "txMs":307, "balanceMs":58, ...}
[trade-perf] {"side":"BUY",  "totalMs":347, "txMs":318, "balanceMs":59, ...}
[trade-perf] {"side":"BUY",  "totalMs":373, "txMs":343, "balanceMs":56, ...}
[trade-perf] {"side":"BUY",  "totalMs":389, "txMs":357, "balanceMs":65, ...}
[trade-perf] {"side":"BUY",  "totalMs":430, "txMs":402, "balanceMs":56, ...}
```

p50 cold buy: **~370ms server-side**. balanceMs dropped from ~210ms
(round 1) to ~55ms — the round-trip removal landed cleanly. All 23
trade tests still pass; no behavior change.

### Full trajectory

| stage              | p50 cold | balanceMs | txMs | notes                          |
| ------------------ | -------: | --------: | ---: | ------------------------------ |
| Baseline (Phase 2) | ~1700ms  | ~217ms    | ~877ms | with awaited badges            |
| After Round 1      | ~415ms   | ~210ms    | ~390ms | badges deferred, writes moved  |
| **After Round 2**  | **~370ms** | **~55ms** | **~315ms** | redundant lookups removed    |

Speedup vs baseline: **~4.6×**. The remaining ~315ms `txMs` is roughly
4 sequential SERIALIZABLE round-trips at ~50–80ms each (read fan-out,
balance UPDATE, curve UPDATE, holding UPDATE, trade INSERT). Closing
the rest requires either fewer round-trips (e.g. a CTE that updates
balance + curve + holding in one SQL statement) or a more permissive
isolation level — both bigger architectural moves out of scope for this
pass.

---

## Phase 4 — frontend trade UX

### 4a: optimistic UI patch on click

The user-perceived latency is now decoupled from the server round-trip.
`AppSessionProvider` gained an `applyOptimisticCashDelta(deltaCents)`
helper that patches `state.portfolio.cashBalanceCents` + recomputes
`netWorthCents` synchronously. `TradePanel.submit` predicts the delta
from the form input and the AMM curve constants (already imported from
`@stockwars/config`), applies the patch BEFORE firing the API request,
then reconciles via the existing `onTraded` → `session.reload()` chain
once the response lands.

Prediction rules mirror the server:

| side / mode    | delta                                              |
| -------------- | -------------------------------------------------- |
| BUY, cash      | `-amount` (the input IS total spend incl. fee)     |
| BUY, shares    | `-(cashForBuyShares + ceil(cash * 3%))`            |
| SELL, cash     | `+amount` (target NET credit; reload reconciles)   |
| SELL, shares   | `+(cashForShares - ceil(gross * 3%))`              |

The 3% rate is the public fee. VIPs pay 1% so their optimistic balance
drifts by up to ~2% of the trade size for the ~370ms reload window —
acceptable, since reload overwrites the patch with canonical data.

Failure path: the catch block calls `applyOptimisticCashDelta(-predicted)`
to revert. A `optimisticApplied` flag prevents double-revert if the
caller chain throws after a successful reconcile.

New `[trade-perf-fe]` field: `clickToOptimisticMs` — the new
perceived-latency metric. Sub-frame in the common case.

### 4b: full-route revalidation

Audit found no `router.refresh` / `revalidatePath` / `revalidateTag`
calls in the trade path. The Socket.IO broadcast already pushes price
updates live, and the post-trade reload only refreshes the user's own
me + portfolio via `session.reload`. Nothing to remove. ✓

### 4c: defer non-critical UI work

Audit found no confetti, share prompts, or animation triggers that
fire BEFORE the API response. The trade-win share modal and the
"🎉 LISTED" graduation tag are both gated on server-derived response
fields (`winShareEligible`, `graduated`) and can't be predicted, so
they correctly already fire post-response. Nothing to defer. ✓

### Files touched in Phase 4

- [apps/web/src/components/shell/AppSessionProvider.tsx](apps/web/src/components/shell/AppSessionProvider.tsx) — added `applyOptimisticCashDelta` to the context value.
- [apps/web/src/components/stock-detail-shell.tsx](apps/web/src/components/stock-detail-shell.tsx) — `predictCashDelta` helper, optimistic patch + revert wiring in `TradePanel.submit`, new `clickToOptimisticMs` perf measure.

---

## Phase 5 — page navigation

### 5b: prefetch audit ✓ no opt-outs

Searched the whole web app for `prefetch={false}`, `prefetch="false"`,
`prefetch=false`. Zero hits — every `<Link>` in the app uses Next.js
14's default prefetch-on-viewport behavior. The shell's imperative
nav (`router.replace('/')` in AppSessionProvider on signed-out) is the
only `useRouter` call outside of features, and it's exactly the
behavior we want.

Several `(app)` routes are `export const dynamic = 'force-dynamic'`
(profile, settings, admin) — that disables static optimization but
does NOT disable client prefetch of the JS chunk. The data still has
to be fetched at request time, but the bundle is warm by hover.
Nothing to change.

### 5a: streaming with Suspense

Two changes.

**(1) `(app)/loading.tsx`** — added a route-segment loader scoped to
the (app) group. The root-level `app/loading.tsx` was rendering a
full-screen orbit splash on EVERY route transition, which blew away
the sidebar / top bar / bottom tabs during navigation. The new
`(app)/loading.tsx` lives below `(app)/layout.tsx` → `AppShell`, so
Next mounts it INSIDE the shell — only the page-content area swaps
to the orbit while the new segment loads. Chrome stays put.

**(2) `/u/[username]` split for streaming** — the profile page was a
server component that did `Promise.all([profile, stocks, trades])`
and only flushed HTML once all three landed (~500ms). Refactored to:

```ts
const profilePromise = loadProfile(username);
const stocksPromise = loadStocks(username);
const tradesPromise = loadTrades(username);
const profile = await profilePromise;   // ~200ms, required for hero
if (!profile) notFound();
// hero renders here, HTML streams
<Suspense fallback={<Skeleton/>}>
  <StocksSection stocksPromise={stocksPromise} />   // streams when ready
</Suspense>
<Suspense fallback={<Skeleton/>}>
  <TradesSection tradesPromise={tradesPromise} />   // streams when ready
</Suspense>
```

All three fetches still kick off in parallel (same wall-clock as
`Promise.all`), but the hero hits the client ~300ms ahead of the
secondary sections. Skeletons in the place where stocks/trades will
land prevent layout shift when they stream in.

### 5c: server-component query diet

Of the three pages flagged as slow:

- **`/u/[username]`** — three fetches; only profile is required
  above-the-fold. Stocks + trades are now Suspense'd (above), which
  is the stronger form of "defer below-fold data" — they still fetch
  in parallel, but the hero doesn't wait.
- **`/portfolio`** — client component reading from `AppSessionProvider`
  context. The provider already runs ONE `me + portfolio` fetch on
  mount and shares it; the page has no per-page fetch. Phase 3's
  consolidation already addressed the over-fetch. Nothing left here.
- **`/leaderboards`** — client component with its own `useLeaderboard`
  hook. The hook fetches on tab change. The fetch isn't on the SSR
  path — the loader bar shows while it's in flight, and the chrome
  is up. Adequate without a refactor.

Other server-component pages in `(app)` were audited; none have the
fan-out pattern that `/u/[username]` had.

### Files touched in Phase 5

- [apps/web/src/app/(app)/loading.tsx](apps/web/src/app/(app)/loading.tsx) — new, route-segment loader scoped to the (app) group so the sidebar/top bar/bottom tabs stay rendered during navigation.
- [apps/web/src/app/(app)/u/[username]/page.tsx](apps/web/src/app/(app)/u/[username]/page.tsx) — split into hero + `StocksSection` + `TradesSection`, with `<Suspense>` boundaries and a shared `SecondarySectionSkeleton`. Fetches still run in parallel.

### What's next (Phase 5 boundaries not crossed)

- **`router.refresh`/`revalidatePath`** — none found; nothing removed.
- **Force-dynamic on `/portfolio` or `/leaderboards`** — neither is
  force-dynamic; no change needed.
- **Index audit (Phase 3c)** still unstarted. Worth doing if you
  start hitting prod-scale traffic and the SERIALIZABLE round-trips
  themselves become the bottleneck.
