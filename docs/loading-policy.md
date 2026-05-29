# Loading Policy

The rules for every loading state in `apps/web`. This document is the
source of truth — Phase 1's audit (`docs/loading-audit.md`) is the
baseline this policy moves us toward.

---

## The four loading surfaces

### 1. Orbit loader (`OrbitLoader*` from `@/components/orbit-loader`)

The 3D orbiting candle ring. Brand moment. Used in **exactly two**
allowed contexts:

1. **Authed shell first-hydration** — a single Suspense boundary
   inside `app/(app)/layout.tsx` (or wherever the authed shell
   mounts), with the orbit as fallback. Catches the gap between
   route navigation and the first paint of the authed shell after
   sign-in or a hard refresh.

2. **Imperative `LoadingOverlayProvider` overlay** — the existing
   `useLoadingOverlay().show()/.hide()` API surfaces a full-screen
   orbit during deliberate user gestures that block on a network
   round-trip and end in a redirect or page reload:

   - Stripe checkout redirects (VIP, currency pack)
   - Stripe-return polling on `/settings/billing?session_id=...`
   - Sign-out + hard reload
   - Delete-account + redirect to `/`
   - Guest "Start trading" → `/markets` (creates guest, navigates)

   This is the right shape because each is a known-blocking gesture
   the user just initiated and the orbit replaces a "did anything
   happen?" inline button-pending state. Do not rip these out.

**Forbidden orbit contexts** (Phase 5 will lock these down):

- Route transitions inside the authed shell (use shape-matched
  skeletons instead — see below).
- Inline early-return loaders inside client `*-shell.tsx` components
  while a `useEffect` fetch is in flight (use skeletons).
- Public/SEO pages (`/`, `/log-in`, `/sign-up`, share routes).
- Sub-section loaders (lists, badges, single cards).

### 2. Skeletons (shape-matched placeholders)

Used as the fallback for any in-page section that's waiting on data
and isn't sub-50ms. Skeletons MUST match the *shape* of the content
they replace: chart skeleton sized like the chart, trade panel
skeleton with button-shaped blocks, comment row with avatar + text
bars at roughly the same layout.

- Built from the primitives in
  `apps/web/src/components/skeletons/primitives.tsx`.
- Always render an identical grid/flex shape to the real content so
  there is **zero layout shift** when the data lands.
- Subtle greys only. Skeletons are placeholders, not decoration —
  do NOT use brand lime (`#C4FF00`) or danger (`#F87171`).

### 3. Nothing (no fallback)

If a section's data resolves in <50ms server-side, omit the Suspense
boundary entirely. Skeletons that flash for one frame are worse than
no skeleton.

### 4. Inline spinner / mini-orbit

Allowed only for **button-internal** in-flight feedback (e.g.
`<OrbitLoaderMini />` inside a pending "Load more" or "Submit trade"
button). Small, in-button, never page-level. The audit lists every
current site; those remain.

---

## Phase 4 application (the two flavors)

Most authed routes are RSC wrappers that delegate to a client
`*-shell.tsx` doing `useAuthedApi` + `useEffect` fetches. Suspense in
`page.tsx` cannot intercept those fetches. That pattern is correct
for a real-time trading app — server-side Clerk-token forwarding,
duplicated socket setup, and losing the easy optimistic-update path
would be a net negative. **We do not refactor these to RSC.**

Phase 4 therefore splits in two:

### Flavor A — RSC routes get true Suspense streaming

Routes that already `await` server-side data:

- `/u/[username]` (`apps/web/src/app/(app)/u/[username]/page.tsx`)
- `/s/[ticker]` (`apps/web/src/app/(app)/s/[ticker]/page.tsx`)
- `/clans/[slug]` (`apps/web/src/app/(app)/clans/[slug]/page.tsx`)

These get the original Phase 4 treatment: split into multiple
`<Suspense>` boundaries, one per section, each with its matching
skeleton as `fallback`. Each section should be a separate async
server component (or RSC subtree) so Suspense streams them
independently.

### Flavor B — client-shell routes get in-place skeleton swap

Every other authed route (~26 of them, listed in the audit) keeps
its existing client shell + `useEffect` fetch pattern. The only
change: the early-return `<OrbitLoaderInline />` at the top of each
shell is replaced with the route's matching shape-shaped skeleton
component at the same return site. No Suspense wrapper, no
architectural change.

The rendering-pipeline difference (Suspense streaming vs.
useEffect-then-swap) is invisible to users once the shell is
mounted. What matters is the placeholder is shape-matched and the
orbit is gone.

---

## Carve-outs

### `<Suspense fallback={null}>` for `useSearchParams()` is allowed

Next 14 requires `useSearchParams()` (and a few sibling hooks) to be
inside a Suspense boundary on prerendered routes. The two existing
boundaries —

- `apps/web/src/app/layout.tsx:101` wrapping `<PostHogPageview>`
- `apps/web/src/app/(marketing)/page.tsx:25` wrapping `<ReferralLandingCapture>`

— exist for that reason and render `null`. They are NOT loading
states. They are a Next.js prerender mechanic. Leave them alone.

Phase 5's "no client-side loaders on public pages" rule is honored
here: `null` is literally rendering nothing.

### Mini-orbit pagination buttons remain

The existing `<OrbitLoaderMini />` uses inside "Load more"/"Load
older" buttons and inside `<StartTradingButton>` are
button-internal, not page-level. They stay.

### `BanOverlay` keeps its raw `<OrbitLoader />`

The ban-status check is a full-viewport blocking gate before any
page content mounts — closer to the authed-shell-hydration case than
to a page loader. It stays.

---

## Quick reference for adding new loaders

| Situation | Use |
|-----------|-----|
| New authed RSC page, awaited data | `<Suspense fallback={<SectionSkeleton />}>` per section |
| New authed client shell, useEffect fetch | Skeleton component at the early-return site |
| New button-internal pending state | `<OrbitLoaderMini />` |
| Stripe redirect / sign-out / similar blocking gesture | `useLoadingOverlay().show()` before the action |
| Sub-50ms server fetch | Nothing — render synchronously |
| Public/SEO page | Nothing — let SSR deliver HTML directly |

When in doubt, copy the closest existing pattern listed above.
