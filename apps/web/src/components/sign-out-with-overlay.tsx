'use client';

import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { useClerk } from '@clerk/nextjs';
import type { ReactNode } from 'react';

/**
 * Drop-in replacement for Clerk's `<SignOutButton>` that surfaces the
 * global orbit overlay while the sign-out request is in flight, then
 * hard-reloads to `/` so every cached client state (sockets, query
 * caches, in-memory user) starts fresh.
 *
 * Clerk's `<SignOutButton>` clones its child and attaches a click
 * handler that calls `signOut()` — but it doesn't give us a hook to
 * show our own loading UI. This wrapper does the same job but routes
 * through the overlay context first so the user gets the candle
 * splash instead of a frozen button.
 */
export function SignOutWithOverlay({ children }: { children: ReactNode }) {
  const { signOut } = useClerk();
  const overlay = useLoadingOverlay();

  const onClick = async () => {
    overlay.show();
    try {
      await signOut();
      window.location.href = '/';
    } catch (err) {
      // Sign-out almost never fails — if it does, drop the overlay so
      // the user isn't stuck staring at the loader, and log so we can
      // tell why if a report comes in.
      console.error('[stockwars] sign-out failed', err);
      overlay.hide();
    }
  };

  // Clone the only child the same way Clerk's <SignOutButton> does so
  // existing call sites (`<SignOutWithOverlay><Button>Sign out</Button></SignOutWithOverlay>`)
  // keep working without a refactor.
  if (!children || typeof children !== 'object' || !('props' in children)) {
    return null;
  }
  const child = children as React.ReactElement<{ onClick?: () => void }>;
  const existingOnClick = child.props.onClick;
  const handler = () => {
    existingOnClick?.();
    void onClick();
  };
  // biome-ignore lint/suspicious/noExplicitAny: cloning preserves the element's own prop shape
  return <child.type {...(child.props as any)} onClick={handler} />;
}
