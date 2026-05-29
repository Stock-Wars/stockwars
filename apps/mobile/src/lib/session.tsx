import { useAuth } from '@clerk/clerk-expo';
import { ApiError, type MeResponse } from '@stockwars/api-client';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useApi } from './api';
import { takePendingGuestMergeToken } from './pending-guest-merge';

// Single-flight retry around the post-signup 401/500 race: Clerk's
// JWT verifier and the API's user-provisioner are eventually
// consistent for ~1s after sign-up. Copied from
// apps/web/src/components/shell/AppSessionProvider.tsx.
async function callWithAuthRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [200, 400, 800];
  for (let i = 0; i <= delays.length; i++) {
    try {
      return await fn();
    } catch (err) {
      const isTransient =
        err instanceof ApiError && (err.status === 401 || err.status === 500) && i < delays.length;
      if (!isTransient) throw err;
      await new Promise((r) => setTimeout(r, delays[i]));
    }
  }
  throw new Error('callWithAuthRetry exhausted');
}

export type SessionState =
  | { kind: 'loading' }
  | { kind: 'unauthed' }
  | { kind: 'ready'; user: MeResponse['user'] }
  | { kind: 'error'; message: string };

type SessionContextValue = {
  state: SessionState;
  reload: () => Promise<void>;
  /**
   * Optimistically patch the `me` user without waiting for /me.
   * Used after a Stripe payment lands so the UI reflects the new
   * balance / VIP status immediately, while the webhook commits
   * the canonical row in the background. A subsequent `reload()`
   * overwrites this patch with whatever the server says.
   */
  patchOptimistic: (patch: Partial<MeResponse['user']>) => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const { isLoaded, isSignedIn, userId } = useAuth();
  const [state, setState] = useState<SessionState>({ kind: 'loading' });

  const load = useCallback(async () => {
    try {
      // Consume any pending guest-merge token before the first /me
      // call lands — server-side `consumeGuestMerge` transfers the
      // old guest's balance/holdings onto this new Clerk user, then
      // /me reflects the merged state.
      const mergeToken = await takePendingGuestMergeToken();
      if (mergeToken) {
        try {
          await api.consumeGuestMerge(mergeToken);
        } catch (err) {
          // Non-fatal: user can keep using the app and an orphan
          // merge can be applied later by an admin. Logging only.
          console.warn('[stockwars] consumeGuestMerge failed', err);
        }
      }
      const me = await callWithAuthRetry(() => api.me());
      setState({ kind: 'ready', user: me.user });
    } catch (err) {
      console.error('[stockwars] session load failed', err);
      const message =
        err instanceof ApiError && err.status === 401
          ? 'Your session expired. Sign in again.'
          : 'Could not load your account.';
      setState({ kind: 'error', message });
    }
  }, [api]);

  useEffect(() => {
    if (!isLoaded) {
      setState({ kind: 'loading' });
      return;
    }
    if (!isSignedIn) {
      setState({ kind: 'unauthed' });
      return;
    }
    setState({ kind: 'loading' });
    // Reference `userId` so the effect re-runs when the Clerk user
    // changes (sign-out + sign-in to a different account) — without
    // this we'd serve a stale /me response under the new identity.
    void userId;
    void load();
  }, [isLoaded, isSignedIn, userId, load]);

  const patchOptimistic = useCallback((patch: Partial<MeResponse['user']>) => {
    setState((prev) =>
      prev.kind === 'ready' ? { ...prev, user: { ...prev.user, ...patch } } : prev,
    );
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({ state, reload: load, patchOptimistic }),
    [state, load, patchOptimistic],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider />');
  return ctx;
}
