'use client';

import { AdminRoleProvider, type AdminRoleValue } from '@/components/admin/admin-role-context';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useUser } from '@clerk/nextjs';
import { ApiError } from '@stockwars/api-client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

type GuardState =
  | { kind: 'loading' }
  | { kind: 'unauthorized' }
  | { kind: 'unauthenticated' }
  | { kind: 'admin'; role: AdminRoleValue };

/**
 * Phase 6: gate any /admin/* page on the server-side `isAdmin` flag.
 * The route handlers already 403 non-admins; this wrapper makes the
 * UI state explicit so the user sees a clean "admin only" screen
 * instead of an empty page that 403s its data fetches in the
 * background.
 *
 * No nav surface here — by design, only admins know `/admin` exists
 * (the site-header link is gated on the same flag). Render a
 * minimalist "go home" affordance for non-admins so a hand-typed
 * URL doesn't strand them.
 */
export function AdminGuard({ children }: { children: ReactNode }): ReactNode {
  const { isLoaded, user } = useUser();
  const api = useAuthedApi();
  const [state, setState] = useState<GuardState>({ kind: 'loading' });

  useEffect(() => {
    if (!isLoaded) return;
    if (!user) {
      setState({ kind: 'unauthenticated' });
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        if (res.user.isAdmin) {
          setState({ kind: 'admin', role: 'ADMIN' });
        } else if (res.user.isWatcher) {
          setState({ kind: 'admin', role: 'WATCHER' });
        } else {
          setState({ kind: 'unauthorized' });
        }
      } catch (err) {
        if (cancelled) return;
        // 401/403 from /api/me both render as the "not authorized"
        // surface — same UX, the distinction doesn't matter to the
        // user. Other errors fall through to the loading state and
        // will retry naturally via Clerk re-render.
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setState({ kind: 'unauthorized' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, user]);

  if (state.kind === 'loading') {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (state.kind === 'unauthenticated') {
    return (
      <main className="container py-12">
        <p className="mb-4 text-brand-textSecondary">Sign in to view this page.</p>
        <Link href="/log-in" className="text-brand-lime hover:underline">
          Log in →
        </Link>
      </main>
    );
  }
  if (state.kind === 'unauthorized') {
    return (
      <main className="container py-12">
        <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Admin only</h1>
        <p className="mb-6 text-brand-textSecondary">
          This area is for moderators. Nothing to see here.
        </p>
        <Link href="/" className="text-brand-lime hover:underline">
          Back to Stock Wars →
        </Link>
      </main>
    );
  }
  return (
    <AdminRoleProvider role={state.role}>
      {state.role === 'WATCHER' ? <WatcherBanner /> : null}
      {children}
    </AdminRoleProvider>
  );
}

/**
 * Persistent banner across the top of every admin page when the
 * viewer is a watcher. Sets expectations so the watcher doesn't
 * wonder why action buttons aren't showing.
 */
function WatcherBanner(): JSX.Element {
  return (
    <div className="border-b border-brand-gold/40 bg-brand-gold/10 px-4 py-2 text-center font-mono text-[10px] uppercase tracking-wider text-brand-gold">
      Watcher mode · read-only · ask a full admin to take action
    </div>
  );
}
