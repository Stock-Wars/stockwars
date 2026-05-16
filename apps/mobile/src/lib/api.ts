import { useAuth } from '@clerk/clerk-expo';
import { ApiClient } from '@stockwars/api-client';
import { useMemo } from 'react';
import { apiBaseUrl } from './env';

// One ApiClient per render of the consumer. Mobile uses Bearer-token
// auth (no cookies) so `getAuthToken` is the only seam — the request
// helper inside ApiClient handles the Authorization header and the
// JSON serialization. Don't switch this to a module-level singleton:
// the closure over `getToken` needs to capture the current Clerk
// session, which changes on sign-in / sign-out.
export function useApi(): ApiClient {
  const { getToken, isSignedIn } = useAuth();
  return useMemo(
    () =>
      new ApiClient({
        baseUrl: apiBaseUrl,
        credentials: 'omit',
        getAuthToken: async () => {
          if (!isSignedIn) return null;
          return getToken();
        },
      }),
    [getToken, isSignedIn],
  );
}

// Unauthenticated client for the first-launch guest-provision call —
// at that point Clerk has no session yet, so we can't go through the
// `useApi` hook. Same baseUrl so all calls hit the same backend.
export function makeAnonApi(): ApiClient {
  return new ApiClient({ baseUrl: apiBaseUrl, credentials: 'omit' });
}
