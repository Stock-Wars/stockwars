'use client';

import { useAuthedApi } from '@/lib/use-authed-api';
import type { DiscoveryFeedResponse, DiscoveryFilter } from '@stockwars/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';

const PAGE_SIZE = 20;

type State = {
  items: DiscoveryFeedResponse['items'];
  loading: boolean;
  error: string | null;
  cursor: string | null;
};

export function useDiscoveryFeed(
  filter: DiscoveryFilter,
  /**
   * Optional free-text search. When non-empty, the server ignores
   * `filter` and returns search results instead. Pass empty string
   * (or omit) to use the chip filter.
   */
  q = '',
): {
  state: State;
  loadMore: () => void;
  patchItem: (stockId: string, patch: Partial<DiscoveryFeedResponse['items'][number]>) => void;
} {
  const api = useAuthedApi();
  const [state, setState] = useState<State>({
    items: [],
    loading: true,
    error: null,
    cursor: null,
  });
  // Mirror the latest cursor in a ref so `loadMore` can read it
  // synchronously. The earlier implementation tried to read it via
  // a setState updater, which React 18 may defer past the
  // surrounding synchronous code (and double-fire in strict mode) —
  // result: `loadMore` saw `cursor === null` every time and the
  // button never advanced.
  const cursorRef = useRef<string | null>(null);
  useEffect(() => {
    cursorRef.current = state.cursor;
  }, [state.cursor]);
  // Guard against overlapping load-more invocations (rapid clicks
  // or a button that ignores `disabled`). Without this, two
  // concurrent loadMore calls both read the same cursor and append
  // duplicate items.
  const inflightRef = useRef(false);

  const fetchPage = useCallback(
    async (cursor: string | null) => {
      try {
        return await api.discoveryFeed({
          filter,
          limit: PAGE_SIZE,
          ...(cursor ? { cursor } : {}),
          ...(q.trim() ? { q: q.trim() } : {}),
        });
      } catch {
        return null;
      }
    },
    [api, filter, q],
  );

  useEffect(() => {
    let cancelled = false;
    setState({ items: [], loading: true, error: null, cursor: null });
    (async () => {
      const res = await fetchPage(null);
      if (cancelled) return;
      if (res === null) {
        setState({
          items: [],
          loading: false,
          error: 'Could not load feed.',
          cursor: null,
        });
        return;
      }
      setState({
        items: res.items,
        loading: false,
        error: null,
        cursor: res.nextCursor,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (inflightRef.current) return;
    const nextCursor = cursorRef.current;
    if (!nextCursor) return;
    inflightRef.current = true;
    setState((s) => ({ ...s, loading: true }));
    (async () => {
      try {
        const res = await fetchPage(nextCursor);
        if (res === null) {
          setState((s) => ({ ...s, loading: false, error: 'Could not load more.' }));
          return;
        }
        setState((s) => ({
          items: [...s.items, ...res.items],
          loading: false,
          error: null,
          cursor: res.nextCursor,
        }));
      } finally {
        inflightRef.current = false;
      }
    })();
  }, [fetchPage]);

  /**
   * Patch a single item in place — used by the heart button so a
   * like flip doesn't require a full feed refetch. Falls through
   * silently if the stock isn't in the current page (the heart
   * button doesn't fire for off-page stocks anyway).
   */
  const patchItem = useCallback(
    (stockId: string, patch: Partial<DiscoveryFeedResponse['items'][number]>) => {
      setState((s) => ({
        ...s,
        items: s.items.map((it) => (it.stockId === stockId ? { ...it, ...patch } : it)),
      }));
    },
    [],
  );

  return { state, loadMore, patchItem };
}
