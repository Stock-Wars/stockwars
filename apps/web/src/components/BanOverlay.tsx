'use client';

import { OrbitLoader } from '@/components/orbit-loader';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useUser } from '@clerk/nextjs';
import { ApiError } from '@stockwars/api-client';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

const POLL_MS = 60_000;
// Cache the latest ban state in sessionStorage so subsequent
// page loads in the same tab apply the gate INSTANTLY (no flash
// of "loading" or — worse — the underlying app for a banned user
// while /api/me is in flight). Cleared on sign-out automatically
// because Clerk wipes the tab session.
const STORAGE_KEY = 'sw_ban_state_v1';

type BanState = {
  isBanned: boolean;
  banReason: string | null;
  activeBanUntil: string | null;
  /** Phase 6.6: comment-only ban window. Treated as a write-ban for
   *  the gate (same semantics as activeBanUntil) — an authenticated
   *  user with this set in the future is locked out of every page
   *  until it passes. */
  commentBannedUntil: string | null;
};

function readCachedBanState(): BanState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BanState;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof parsed.isBanned === 'boolean' &&
      (parsed.banReason === null || typeof parsed.banReason === 'string') &&
      (parsed.activeBanUntil === null || typeof parsed.activeBanUntil === 'string') &&
      (parsed.commentBannedUntil === undefined ||
        parsed.commentBannedUntil === null ||
        typeof parsed.commentBannedUntil === 'string')
    ) {
      // Backfill optional new field for cached states written before
      // 6.6 — null is the safe "no ban" value.
      return { ...parsed, commentBannedUntil: parsed.commentBannedUntil ?? null };
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedBanState(state: BanState): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // sessionStorage may be unavailable (privacy modes); fall back
    // to in-memory state only. Worst case the next nav re-fetches.
  }
}

/**
 * Phase 6 follow-up: full-screen lockout when the signed-in user is
 * either permanently banned (`isBanned = true`, Strike 3) or under a
 * timed write-ban (`activeBanUntil > now`, Strike 2). Wraps the entire
 * app: when banned, REPLACES children with a lockout screen so the
 * underlying pages don't even mount — no flash of portfolio behind the
 * overlay, no chance to interact with anything via DevTools or
 * keyboard tabbing.
 *
 * Polls /api/me every 60s in case a moderator clears the ban while
 * the user is on the page (rare but it should resolve without a
 * page refresh). The auth middleware lets /api/me through even for
 * permanently-banned users specifically so this gate has a source of
 * truth — every other endpoint still 403s.
 *
 * Anonymous viewers and signed-out users see normal app UI; this only
 * gates Clerk-authenticated sessions.
 */
export function BanOverlay({ children }: { children: ReactNode }): JSX.Element {
  const { isLoaded, isSignedIn } = useUser();
  const api = useAuthedApi();
  // `state === null` means we don't yet know — could be banned, could
  // not be. For signed-in users we render a loading screen rather than
  // the underlying app to close the gap where a banned user could
  // briefly see + interact with pages while /api/me is in flight.
  //
  // We DO NOT initialize from sessionStorage synchronously: that
  // would cause a server/client hydration mismatch (server renders
  // the LoadingScreen because it has no sessionStorage; client would
  // render the BannedScreen if a cached value exists). Instead the
  // cache is hydrated in a useEffect right after mount — which means
  // a banned user might see the LoadingScreen for one frame, but
  // never the underlying app.
  const [state, setState] = useState<BanState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Hydrate from sessionStorage once on mount so a refresh inside the
  // same tab applies the gate before /api/me round-trips. Runs in an
  // effect (not as the initial useState value) to keep server +
  // client first renders identical.
  useEffect(() => {
    const cached = readCachedBanState();
    if (cached) setState(cached);
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      // Anonymous viewers: clear any cached state and never gate.
      setState(null);
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return;
    }
    let cancelled = false;
    const fetchOnce = async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        const next: BanState = {
          isBanned: res.user.isBanned,
          banReason: res.user.banReason,
          activeBanUntil: res.user.activeBanUntil,
          commentBannedUntil: res.user.commentBannedUntil,
        };
        setState(next);
        writeCachedBanState(next);
      } catch (err) {
        if (cancelled) return;
        // 401 during early Clerk init — leave the cached state in
        // place; the poll will re-try. We deliberately do NOT clear
        // state here, so a banned user who refreshes mid-init keeps
        // seeing the gate from the cached state instead of falling
        // through to the app.
        if (!(err instanceof ApiError)) {
          /* network blip; keep state */
        }
      }
    };
    void fetchOnce();
    const handle = setInterval(fetchOnce, POLL_MS);
    // Also re-poll the moment the tab becomes visible again. Closes
    // the worst-case gap between "admin issued a strike" and "the
    // affected user actually sees the ban screen" — without this,
    // they'd have to wait up to POLL_MS even after switching tabs.
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) void fetchOnce();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      cancelled = true;
      clearInterval(handle);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [api, isLoaded, isSignedIn]);

  // Tick `now` every second so the BannedScreen countdown timer
  // updates in real time AND a Strike-2 ban auto-dismisses the moment
  // its window passes (no refresh needed). 1Hz is cheap — we only tick
  // when the overlay is mounted.
  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(handle);
  }, []);

  // Anonymous + Clerk-loaded → render children, no gate.
  if (isLoaded && !isSignedIn) return <>{children}</>;

  // Signed in but state hasn't resolved yet → loading. Banned users
  // never see the app underneath; non-banned users see a brief
  // loading screen on first sign-in, then children for the rest of
  // the session (the fetch result keeps state populated).
  if (state === null) return <LoadingScreen />;

  const strikeWindowActive =
    state.activeBanUntil !== null && new Date(state.activeBanUntil).getTime() > now;
  const commentWindowActive =
    state.commentBannedUntil !== null && new Date(state.commentBannedUntil).getTime() > now;
  const tempBanned = (strikeWindowActive || commentWindowActive) && !state.isBanned;
  const isBlocked = state.isBanned || tempBanned;

  if (!isBlocked) return <>{children}</>;
  // When BOTH windows are set, prefer the strike (Strike-2 is a
  // strictly broader lockout than a comment ban; surfacing the
  // comment ban while a strike was also active would understate
  // the situation). Falls back to the comment-ban window otherwise.
  const variant: BanVariant = state.isBanned
    ? 'permanent'
    : strikeWindowActive
      ? 'strike'
      : 'comment';
  const unbanAt = state.isBanned
    ? null
    : strikeWindowActive
      ? state.activeBanUntil
      : state.commentBannedUntil;
  return <BannedScreen state={state} variant={variant} unbanAt={unbanAt} now={now} />;
}

type BanVariant = 'permanent' | 'strike' | 'comment';

function LoadingScreen(): JSX.Element {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-brand-midnight"
      aria-busy="true"
      aria-live="polite"
    >
      <OrbitLoader />
    </div>
  );
}

function BannedScreen({
  state,
  variant,
  unbanAt,
  now,
}: {
  state: BanState;
  variant: BanVariant;
  unbanAt: string | null;
  now: number;
}): JSX.Element {
  const isPermanent = variant === 'permanent';
  const unbanAtMs = unbanAt ? new Date(unbanAt).getTime() : null;
  const remainingMs = unbanAtMs !== null ? Math.max(0, unbanAtMs - now) : null;
  const tag =
    variant === 'permanent'
      ? 'Permanent ban · Strike 3'
      : variant === 'strike'
        ? 'Temporary ban · Strike 2'
        : 'Comment ban';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="You are banned"
      // Block every interaction with anything beneath us — the
      // backdrop is opaque, fixed, full-viewport, and on the highest
      // stacking layer. There's no close button on purpose: the
      // overlay is impassable.
      className="fixed inset-0 z-[1000] flex flex-col items-center justify-center bg-brand-midnight p-6 text-center"
    >
      <div className="w-full max-w-md rounded-2xl border border-brand-down/50 bg-brand-surface p-8 shadow-2xl">
        <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-brand-down">
          {tag}
        </div>
        <h1 className="mb-3 font-display text-3xl font-bold text-brand-textPrimary">
          You are banned
        </h1>
        {state.banReason ? (
          <div className="mb-5 rounded-md border border-border bg-brand-surfaceElev p-3 text-left">
            <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Reason
            </div>
            <p className="mt-1 whitespace-pre-wrap break-words font-body text-sm text-brand-textPrimary">
              {state.banReason}
            </p>
          </div>
        ) : null}

        {isPermanent ? (
          <p className="mb-5 font-body text-sm text-brand-textSecondary">
            You can no longer post, trade, or otherwise interact with Stock Wars.
          </p>
        ) : remainingMs !== null ? (
          <div className="mb-5">
            <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Unban in
            </div>
            <div
              aria-live="polite"
              className="font-mono text-3xl font-bold tabular-nums text-brand-lime"
            >
              {formatRemaining(remainingMs)}
            </div>
          </div>
        ) : (
          <p className="mb-5 font-body text-sm text-brand-textSecondary">
            Your access will be restored when the ban lifts.
          </p>
        )}

        <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          Questions? Email support@stockwars.app
        </p>
      </div>
    </div>
  );
}

/**
 * Format a positive ms duration as `Dd HH:MM:SS` / `HH:MM:SS` /
 * `MM:SS`, dropping the leading buckets when they're zero. Tabular
 * numerals on the consumer side keep it from jittering as digits
 * change.
 */
function formatRemaining(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(totalSec / 86_400);
  const hours = Math.floor((totalSec % 86_400) / 3_600);
  const mins = Math.floor((totalSec % 3_600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  if (hours > 0) return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}
