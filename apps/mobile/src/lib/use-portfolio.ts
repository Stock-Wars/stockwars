import type { PortfolioResponse } from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';
import { useApi } from './api';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; portfolio: PortfolioResponse }
  | { kind: 'error'; message: string };

/**
 * Single-flight portfolio loader for the Portfolio tab. Returns
 * `{state, refresh}` so the consumer can wire RefreshControl. Reload
 * also fires when the session reload patches cash balance (Trade
 * Panel → onTraded → reload), keeping holdings + net worth in lockstep
 * with the trade outcome.
 */
export function usePortfolio() {
  const api = useApi();
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    try {
      const portfolio = await api.portfolio();
      setState({ kind: 'ready', portfolio });
    } catch (err) {
      console.error('[stockwars] portfolio load failed', err);
      setState({ kind: 'error', message: 'Could not load your portfolio.' });
    }
  }, [api]);

  useEffect(() => {
    setState({ kind: 'loading' });
    void load();
  }, [load]);

  return { state, refresh: load };
}
