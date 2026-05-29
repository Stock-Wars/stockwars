# Loading Audit — Phase 1

Inventory of the current loading surfaces in `apps/web`. No behaviour
changes in this pass; this document is the baseline for Phase 2.

The orbit loader lives at
[`apps/web/src/components/orbit-loader.tsx`](../apps/web/src/components/orbit-loader.tsx)
and exports four variants:

- `OrbitLoader` — the raw 180px ring (used by full-screen wrappers + the BanOverlay)
- `OrbitLoaderFullScreen` — fixed-position viewport-covering overlay
- `OrbitLoaderInline` — centered ring with `py-12` padding for use inside shells
- `OrbitLoaderMini` — `scale(0.18)` (~32px) for button-internal pending states

A second helper, `LoadingOverlayProvider` (in
`apps/web/src/components/providers/loading-overlay-provider.tsx`),
mounts a global `OrbitLoaderFullScreen` and is triggered imperatively
via `useLoadingOverlay().show()/.hide()` for in-flight async actions
(Stripe checkout, sign-out, etc.). Those callers are NOT listed in
the call-site table below since they invoke the overlay via context,
not by rendering the component directly.

---

## 1. Orbit loader call sites

> Source files for the component itself
> (`orbit-loader.tsx`, `orbit-loader.module.css`,
> `loading-overlay-provider.tsx`, `candle-loader.tsx`) are excluded.

### Route-segment loaders (Next.js `loading.tsx`)

| File | Line | Variant | Purpose |
|------|------|---------|---------|
| `src/app/loading.tsx` | 13 | `OrbitLoaderFullScreen` | Root route-segment Suspense fallback. Fires on first page load + any transition that crosses the root segment. |
| `src/app/(app)/loading.tsx` | (`OrbitLoaderInline` wrapped in `min-h-[60vh]`) | `OrbitLoaderInline` | Intra-shell transition fallback for the authed (app) route group. Keeps the AppShell chrome visible. |

### Shell-internal "still loading data" fallbacks (page-level)

| File | Line | Variant | Triggered when |
|------|------|---------|----------------|
| `src/app/(app)/admin/admin-shell.tsx` | 96 | `OrbitLoaderInline` | Admin stats payload still loading |
| `src/app/(app)/admin/comments/comments-shell.tsx` | 33 | `OrbitLoaderInline` | Clerk `isLoaded` false |
| `src/app/(app)/admin/comments/comments-shell.tsx` | 138 | `OrbitLoaderInline` | Comment list loading |
| `src/app/(app)/admin/comments/comments-shell.tsx` | 243 | `OrbitLoaderInline` | Mod-log tab loading |
| `src/app/(app)/admin/economy/economy-shell.tsx` | 154 | `OrbitLoaderInline` | Economy payload loading |
| `src/app/(app)/admin/promotion/promotion-shell.tsx` | 106 | `OrbitLoaderInline` | Admin role list loading |
| `src/app/(app)/clans/[slug]/clan-detail-shell.tsx` | 93 | `OrbitLoaderInline` | Clan detail loading |
| `src/app/(app)/clans/[slug]/clan-detail-shell.tsx` | 261 | `OrbitLoaderInline` | Clan stocks list loading |
| `src/app/(app)/clans/[slug]/clan-detail-shell.tsx` | 321 | `OrbitLoaderInline` | Clan members list loading |
| `src/app/(app)/clans/[slug]/settings/clan-settings-shell.tsx` | 82 | `OrbitLoaderInline` | Clan settings loading |
| `src/app/(app)/leaderboards/leaderboard-tabs.tsx` | 162, 240, 349, 455 | `OrbitLoaderInline` | Per-tab initial loads (Traders, Creators, Stocks, Clans) |
| `src/app/(app)/refer/refer-shell.tsx` | 62 | `OrbitLoaderInline` | Referrals payload loading |
| `src/app/(app)/s/[ticker]/edit/stock-branding-shell.tsx` | 111, 128 | `OrbitLoaderInline` | Stock + viewer-user loading |
| `src/app/(app)/settings/billing/billing-shell.tsx` | 246 | `OrbitLoaderInline` | Subscription state loading |
| `src/app/(app)/settings/notifications/notifications-shell.tsx` | 47 | `OrbitLoaderInline` | Prefs loading |
| `src/components/admin/AdminGuard.tsx` | 72 | `OrbitLoaderInline` | Admin gate resolving |
| `src/components/guest-aware-clerk-shell.tsx` | 73 | `OrbitLoaderInline` | Clerk auth state resolving |
| `src/components/profile-shell.tsx` | 107 | `OrbitLoaderInline` | `/api/me` loading |
| `src/components/settings-shell.tsx` | 34 | `OrbitLoaderInline` | Clerk `isLoaded` false |
| `src/components/stock-detail-shell.tsx` | 195 | `OrbitLoaderInline` | Stock-detail payload loading |
| `src/components/stock-list-shell.tsx` | 130 | `OrbitLoaderInline` | Markets feed initial load |

### Shell-internal section loaders (sub-page)

| File | Line | Variant | Purpose |
|------|------|---------|---------|
| `src/components/badges/PrestigeShowcase.tsx` | 74 | `OrbitLoaderInline` | Tier progress fetch on the profile page |
| `src/components/billing/PurchaseHistory.tsx` | 100 | `OrbitLoaderInline` | Initial purchase list |
| `src/components/billing/SettingsBillingSection.tsx` | 131 | `OrbitLoaderInline` | VIP subsection while subscription resolves |
| `src/components/billing/SettingsBillingSection.tsx` | 214 | `OrbitLoaderInline` | Purchases subsection while list resolves |
| `src/components/cosmetics/VipCustomizationHub.tsx` | 88, 154 | `OrbitLoaderInline` | VIP hub + per-stock dropdown loaders |

### Inline mini / in-button states

| File | Line | Variant | Purpose |
|------|------|---------|---------|
| `src/app/(app)/admin/comments/comments-shell.tsx` | 211 | `OrbitLoaderMini` | "Load more" pending |
| `src/app/(app)/admin/modlog/modlog-shell.tsx` | 121 | `OrbitLoaderMini` | "Load more" pending |
| `src/app/(app)/admin/reports/reports-shell.tsx` | 133 | `OrbitLoaderMini` | "Load more" pending |
| `src/app/(app)/admin/stocks/stocks-shell.tsx` | 122 | `OrbitLoaderMini` | "Load more" pending |
| `src/app/(app)/admin/users/users-shell.tsx` | 108 | `OrbitLoaderMini` | "Load more" pending |
| `src/app/(app)/leaderboards/leaderboard-tabs.tsx` | 338, 444, 577 | `OrbitLoaderMini` | "Load more" pending (3 tabs) |
| `src/components/billing/PurchaseHistory.tsx` | 160 | `OrbitLoaderMini` | "Load more" pending |
| `src/components/clans/ClanChat.tsx` | 169 | `OrbitLoaderMini` | "Load older" pending |
| `src/components/settings-shell.tsx` | 848 | `OrbitLoaderMini` | Email-digest toggle while prefs resolve |
| `src/components/start-trading-button.tsx` | 91 | `OrbitLoaderMini` | "Start trading" pre-ready + in-flight |
| `src/components/stock-chart.tsx` | 502 | `OrbitLoaderMini` | Top-right indicator while a chart timeframe fetch is in flight |
| `src/components/stock-list-shell.tsx` | 368 | `OrbitLoaderMini` | "Load more" pending |

### Other

| File | Line | Variant | Purpose |
|------|------|---------|---------|
| `src/components/BanOverlay.tsx` | 222 | `OrbitLoader` (raw) | Full-screen loader while ban status check resolves; this is the only non-mini use of the raw component outside the `*FullScreen` wrapper. |

**Total**: 1 root `loading.tsx`, 1 group `loading.tsx`, 30 shell-internal
"page-level" early-return fallbacks, 5 sub-page section fallbacks, 16
mini in-button uses, 1 raw use in BanOverlay. The global
`LoadingOverlayProvider` is mounted once in `src/app/layout.tsx`.

---

## 2. `loading.tsx` files

| File | Route covered | Renders |
|------|---------------|---------|
| `src/app/loading.tsx` | Everything under `/` (root segment). Fires on first navigation, on any transition that crosses the root segment, and as the parent fallback when a deeper loading.tsx is absent. | `OrbitLoaderFullScreen` (fixed inset-0 overlay on `bg-brand-midnight`) |
| `src/app/(app)/loading.tsx` | The `(app)` route group — every signed-in surface (markets, stocks, portfolio, leaderboards, profile, settings, admin, clans, refer, create). | Centered `OrbitLoaderInline` inside the persistent `AppShell` chrome |

There is no `loading.tsx` in `(marketing)/`, `(marketing)/log-in/`,
or `(marketing)/sign-up/` — those rely on the root loader.

---

## 3. `<Suspense>` boundaries

Only two `<Suspense>` boundaries exist in the app today; neither is
related to data fetching for a route's primary content.

| File | Line | Wraps | Fallback |
|------|------|-------|----------|
| `src/app/layout.tsx` | 101 | `<PostHogPageview>` | `null` |
| `src/app/(marketing)/page.tsx` | 25 | `<ReferralLandingCapture>` | `null` |

Both exist solely because the wrapped component reads
`useSearchParams()` and Next requires a Suspense boundary for that
hook. Neither pairs with a skeleton.

**Implication for Phase 4**: there are essentially no existing
Suspense scaffolds to repurpose. Phase 4 will be adding new
boundaries from scratch.

---

## 4. Route segment census

For each route under `app/`: is the page a **server component** that
`await`s data (Suspense-aware), or a thin server wrapper that
delegates to a **client `*-shell.tsx`** which fetches via `useEffect`
(NOT Suspense-aware)?

### `(marketing)` group

| Route | Style | Notes |
|-------|-------|-------|
| `/` | RSC wrapper | Renders `<LandingPage />` (client) + a `<ReferralLandingCapture />` Suspense-null child. |
| `/log-in/[[...rest]]` | RSC, no data fetches | Renders Clerk `<SignIn />`. |
| `/sign-up/[[...rest]]` | RSC, no data fetches | Renders Clerk `<SignUp />`. |

No `loading.tsx`. Public/SEO surfaces — Phase 5 says: "no client-side loaders at all".

### `(app)` group — RSC pages that already `await` data server-side

These pages are already shaped for the Phase 4 pattern. Each defers
real fetching to subcomponents that could be wrapped in `<Suspense>`
with matching skeletons.

| Route | Notes |
|-------|-------|
| `/s/[ticker]` | RSC; `await`s `publicStock` for metadata + delegates page render to `StockDetailShell` (client). Most data still fetched client-side inside the shell — this would need refactoring for true Suspense streaming. |
| `/clans/[slug]` | RSC; `await`s clan summary for `generateMetadata`. Page itself delegates to a client shell. |
| `/u/[username]` | RSC; 14 `await` calls — heaviest server-data page. Strong Suspense candidate. |

### `(app)` group — RSC wrapper → client `*-shell.tsx` (CSR data fetching)

These pages are thin re-exports of a client shell that does ALL its
data fetching via `useAuthedApi` + `useState/useEffect`. Suspense
cannot intercept those fetches today — the shells gate their own
render with early-return loaders (the call sites listed in section 1).

| Route | Shell component | Internal loader (line) |
|-------|-----------------|------------------------|
| `/admin` | `admin-shell.tsx` | 96 |
| `/admin/comments` | `comments-shell.tsx` | 33, 138, 243 |
| `/admin/economy` | `economy-shell.tsx` | 154 |
| `/admin/modlog` | `modlog-shell.tsx` | (pagination button only) |
| `/admin/promotion` | `promotion-shell.tsx` | 106 |
| `/admin/reports` | `reports-shell.tsx` | (pagination button only) |
| `/admin/stocks` | `stocks-shell.tsx` | (pagination button only) |
| `/admin/stocks/[stockId]` | own client page | — |
| `/admin/users` | `users-shell.tsx` | (pagination button only) |
| `/admin/users/[userId]` | own client page | — |
| `/clans` | own client page | — |
| `/clans/new` | own client page | — |
| `/clans/[slug]/settings` | `clan-settings-shell.tsx` | 82 |
| `/create` | own client page | — |
| `/leaderboards` | `leaderboard-tabs.tsx` | 162, 240, 349, 455 |
| `/markets` | `stock-list-shell.tsx` | 130 |
| `/portfolio` | own client page | — |
| `/profile` | `profile-shell.tsx` | 107 |
| `/refer` | `refer-shell.tsx` | 62 |
| `/s/[ticker]/edit` | `stock-branding-shell.tsx` | 111, 128 |
| `/settings` | `settings-shell.tsx` | 34 |
| `/settings/billing` | `billing-shell.tsx` | 246 |
| `/settings/notifications` | `notifications-shell.tsx` | 47 |

> **Architectural callout for Phase 4**: 80%+ of authed routes are
> client-shell + `useEffect`-driven fetching, so a "Suspense boundary
> per section in page.tsx" pattern *will not fire* for their data
> loads without an underlying refactor (move the fetch into async RSC
> subcomponents, or migrate to a Suspense-aware data layer). The
> low-effort path is to keep those shells client-side and **swap the
> early-return `<OrbitLoaderInline />` for shape-matched skeleton
> components** — same callsite, different fallback. The Suspense
> pattern from Phase 4 still works for the three RSC-already pages
> (`/s/[ticker]`, `/clans/[slug]`, `/u/[username]`) and any new RSC
> routes. Please confirm direction before Phase 4.

---

## Phase 1 deliverable status

- [x] All orbit loader call sites listed (above, grouped by category).
- [x] All `loading.tsx` files listed (2).
- [x] All `<Suspense>` boundaries listed (2 — both unrelated to data
  loading).
- [x] Route segment census with RSC-vs-client-shell split.

No code changes were made. Stopping here for review per Phase 1
instructions.
