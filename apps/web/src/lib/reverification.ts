'use client';

import { useClerk } from '@clerk/nextjs';
import { isClerkAPIResponseError } from '@clerk/nextjs/errors';
import { useCallback } from 'react';

/**
 * Phase 2.6 Fix 3: programmatic Clerk reverification helper.
 *
 * Clerk's `useReverification(fetcher)` hook is the documented way to handle
 * step-up verification, but it only intercepts errors from a single wrapped
 * call. For UI flows that fire mutations from many entry points (settings
 * username save, email-claim createEmailAddress + prepareVerification +
 * attemptVerification), wrapping each one in its own hook is awkward and
 * hides the retry-on-failure pattern.
 *
 * This helper exposes the same machinery as a Promise-based opener:
 *
 * ```ts
 * const openReverify = useOpenReverificationModal();
 * try { await user.update({ username }); }
 * catch (err) {
 *   if (isReverificationError(err)) {
 *     const verified = await openReverify();
 *     if (verified) return retry();
 *   }
 *   throw err;
 * }
 * ```
 *
 * Implementation note: this calls `clerk.__internal_openReverification`,
 * which is the SAME function `useReverification` calls internally. The
 * `__internal_` prefix means it's not part of the documented public API, so
 * if Clerk renames it in a future major we'll need to follow. As of the
 * `@clerk/shared@2.22.x` shipped here, this is the only mechanism that
 * pops the modal without going through `useReverification`.
 */

const REVERIFICATION_ERROR_CODE = 'session_reverification_required';

export function isReverificationError(err: unknown): boolean {
  if (!isClerkAPIResponseError(err)) return false;
  return err.errors.some((e) => e.code === REVERIFICATION_ERROR_CODE);
}

type OpenReverificationProps = {
  afterVerification?: () => void;
  afterVerificationCancelled?: () => void;
};

/** Subset of `useClerk()` we rely on. Cast through `unknown` because the
 * `__internal_*` surface is not in Clerk's public types. */
type ClerkWithReverification = {
  __internal_openReverification?: (props: OpenReverificationProps) => void;
};

export function useOpenReverificationModal(): () => Promise<boolean> {
  const clerk = useClerk();
  return useCallback(
    () =>
      new Promise<boolean>((resolve) => {
        const opener = (clerk as unknown as ClerkWithReverification).__internal_openReverification;
        if (!opener) {
          // Defensive: if the Clerk SDK ever drops this internal method, fall
          // back to "user said no" rather than hanging the UI forever.
          console.warn('[stockwars] Clerk __internal_openReverification not available');
          resolve(false);
          return;
        }
        opener({
          afterVerification: () => resolve(true),
          afterVerificationCancelled: () => resolve(false),
        });
      }),
    [clerk],
  );
}
