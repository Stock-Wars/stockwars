'use client';

import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';

/**
 * Phase 6 follow-up: admin role broadcast inside AdminGuard.
 *
 * - 'ADMIN'   — full admin. Every UI affordance shows.
 * - 'WATCHER' — read-only admin. Write affordances are hidden via
 *               the `<WriteOnly>` wrapper / `useIsFullAdmin()` check
 *               so watchers can't even attempt actions that the
 *               server would 403 anyway.
 */
export type AdminRoleValue = 'ADMIN' | 'WATCHER';

const Ctx = createContext<AdminRoleValue | null>(null);

export function AdminRoleProvider({
  role,
  children,
}: {
  role: AdminRoleValue;
  children: ReactNode;
}): JSX.Element {
  return <Ctx.Provider value={role}>{children}</Ctx.Provider>;
}

/**
 * Returns the current admin role. Returns null when called outside
 * an AdminGuard — callers should only invoke this from admin pages.
 */
export function useAdminRole(): AdminRoleValue | null {
  return useContext(Ctx);
}

export function useIsFullAdmin(): boolean {
  return useAdminRole() === 'ADMIN';
}

/**
 * Renders children only when the current admin is a FULL admin.
 * Watchers see nothing (or the optional `fallback`). Use this around
 * every action button, modal trigger, mutating form, etc., on admin
 * pages — it keeps watcher UX clean (no buttons that just 403) without
 * requiring callers to plumb the role through every component.
 */
export function WriteOnly({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}): JSX.Element | null {
  const isFull = useIsFullAdmin();
  if (!isFull) return fallback ? <>{fallback}</> : null;
  return <>{children}</>;
}
