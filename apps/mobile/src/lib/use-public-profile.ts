import {
  ApiError,
  type PublicProfile,
  type PublicUserStocksResponse,
  type PublicUserTradesResponse,
} from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';
import { useApi } from './api';

type State =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      profile: PublicProfile;
      stocks: PublicUserStocksResponse;
      trades: PublicUserTradesResponse;
    }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string };

/**
 * Public-profile bundle loader. Fires the three /api/public/users/...
 * fetches in parallel — the page can render the hero as soon as
 * profile lands, with stocks + trades populating below. The state
 * shape mirrors the web loader (profile required, stocks + trades
 * graceful-empty on failure) so the page UI logic stays identical.
 */
export function usePublicProfile(username: string | null) {
  const api = useApi();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    if (!username) {
      setState({ kind: 'not_found' });
      return;
    }
    setState({ kind: 'loading' });
    try {
      const [profile, stocks, trades] = await Promise.all([
        api.publicProfile(username),
        api.publicUserStocks(username).catch((err): PublicUserStocksResponse => {
          if (err instanceof ApiError) return { stocks: [] };
          throw err;
        }),
        api.publicUserTrades(username).catch((err): PublicUserTradesResponse => {
          if (err instanceof ApiError) return { trades: [] };
          throw err;
        }),
      ]);
      setState({ kind: 'ready', profile, stocks, trades });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setState({ kind: 'not_found' });
        return;
      }
      console.error('[stockwars] publicProfile load failed', err);
      setState({ kind: 'error', message: 'Could not load this profile.' });
    }
  }, [api, username]);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, refresh: load };
}
