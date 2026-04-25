'use client';

import { useAuth } from '@clerk/nextjs';
import { ApiClient } from '@stockwars/api-client';
import { useMemo } from 'react';

const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/**
 * Returns a memoized ApiClient that injects the current Clerk JWT as a
 * Bearer token. Cross-origin (web on :3000, API on :3001) means the cookie
 * isn't auto-sent, so the JWT path is the only one that works in dev.
 */
export function useAuthedApi(): ApiClient {
  const { getToken } = useAuth();
  return useMemo(
    () => new ApiClient({ baseUrl, getAuthToken: () => getToken(), credentials: 'omit' }),
    [getToken],
  );
}
