import type { DiscoveryFeedResponse, DiscoveryFilter, DiscoveryItem } from '@stockwars/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from './api';

type State = {
  items: DiscoveryItem[];
  loading: boolean;
  loadingMore: boolean;
  refreshing: boolean;
  error: string | null;
  cursor: string | null;
};

/**
 * Cursor-paginated discovery feed loader. Mirror of apps/web's
 * use-discovery-feed.ts but adapted for FlatList consumption:
 *
 *   - `loading` = initial first-page fetch (skeleton list).
 *   - `loadingMore` = appending the next page on scroll-end.
 *   - `refreshing` = pull-to-refresh in progress (existing list stays
 *     mounted while the head reloads).
 *
 * Filter + query both reset the cursor and replace the list. A 250ms
 * debounce is baked into the q parameter on the call site (the
 * Markets screen owns the input box).
 */
export function useDiscoveryFeed(filter: DiscoveryFilter, q: string) {
  const api = useApi();
  const [state, setState] = useState<State>({
    items: [],
    loading: true,
    loadingMore: false,
    refreshing: false,
    error: null,
    cursor: null,
  });
  // Guard against stale responses overwriting the current filter/query
  // results. Bumps on every fresh load — only the latest request's
  // result is applied.
  const reqIdRef = useRef(0);

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      const myReq = ++reqIdRef.current;
      setState((prev) => ({
        ...prev,
        loading: mode === 'initial' ? true : prev.loading,
        refreshing: mode === 'refresh',
        error: null,
      }));
      try {
        const res: DiscoveryFeedResponse = await api.discoveryFeed({
          filter,
          q: q.trim() ? q.trim() : undefined,
        });
        if (reqIdRef.current !== myReq) return;
        setState({
          items: res.items,
          loading: false,
          loadingMore: false,
          refreshing: false,
          error: null,
          cursor: res.nextCursor,
        });
      } catch (err) {
        if (reqIdRef.current !== myReq) return;
        console.error('[stockwars] discoveryFeed failed', err);
        setState((prev) => ({
          ...prev,
          loading: false,
          loadingMore: false,
          refreshing: false,
          error: 'Could not load stocks.',
        }));
      }
    },
    [api, filter, q],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  const refresh = useCallback(() => load('refresh'), [load]);

  const loadMore = useCallback(async () => {
    setState((prev) => {
      if (prev.loadingMore || prev.loading || !prev.cursor) return prev;
      return { ...prev, loadingMore: true };
    });
    // Read the cursor after the setState commit using a small
    // workaround: stash the current cursor at call time.
    const cursor = state.cursor;
    if (!cursor || state.loading || state.loadingMore) return;
    const myReq = ++reqIdRef.current;
    try {
      const res = await api.discoveryFeed({
        filter,
        q: q.trim() ? q.trim() : undefined,
        cursor,
      });
      if (reqIdRef.current !== myReq) return;
      setState((prev) => ({
        ...prev,
        items: [...prev.items, ...res.items],
        loadingMore: false,
        cursor: res.nextCursor,
      }));
    } catch (err) {
      if (reqIdRef.current !== myReq) return;
      console.error('[stockwars] discoveryFeed more failed', err);
      setState((prev) => ({ ...prev, loadingMore: false }));
    }
  }, [api, filter, q, state.cursor, state.loading, state.loadingMore]);

  return { state, refresh, loadMore };
}
