'use client';

import { useAuthedApi } from '@/lib/use-authed-api';
import type {
  ClanLeaderboardRow,
  CreatorRow,
  LeaderboardPeriod,
  StockLeaderboardRow,
  TraderRow,
} from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';

const PAGE_SIZE = 50;

export type LeaderboardTab = 'traders' | 'creators' | 'stocks' | 'clans';
export type ClanSort = 'members' | 'networth';

type RowOf<T extends LeaderboardTab> = T extends 'traders'
  ? TraderRow
  : T extends 'creators'
    ? CreatorRow
    : T extends 'stocks'
      ? StockLeaderboardRow
      : ClanLeaderboardRow;

type State<T extends LeaderboardTab> = {
  rows: RowOf<T>[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
};

/**
 * Generic leaderboard hook. Tab + period together drive the cache
 * key — switching tabs resets the page; "Load more" appends. All
 * three boards now respect `period` (Phase 4 follow-up made
 * creators + stocks accept all_time alongside the existing weekly).
 *
 * Clans tab ignores `period` (the leaderboard is current-state, not
 * windowed) and reads `clanSort` to pick the ranking dimension.
 */
export function useLeaderboard<T extends LeaderboardTab>(
  tab: T,
  period: LeaderboardPeriod,
  clanSort: ClanSort = 'members',
): {
  state: State<T>;
  loadMore: () => void;
} {
  const api = useAuthedApi();
  const [state, setState] = useState<State<T>>({
    rows: [],
    loading: true,
    error: null,
    hasMore: false,
  });

  const fetchPage = useCallback(
    async (offset: number) => {
      try {
        let rows: RowOf<T>[];
        if (tab === 'traders') {
          const res = await api.leaderboardTraders({ period, limit: PAGE_SIZE, offset });
          rows = res.rows as RowOf<T>[];
        } else if (tab === 'creators') {
          const res = await api.leaderboardCreators({ period, limit: PAGE_SIZE, offset });
          rows = res.rows as RowOf<T>[];
        } else if (tab === 'stocks') {
          // Unified Stocks board — composite (currentPrice + weekly bps)
          // ranking handled server-side. No direction/sub-mode needed.
          const res = await api.leaderboardStocks({ period, limit: PAGE_SIZE, offset });
          rows = res.rows as RowOf<T>[];
        } else {
          const res = await api.leaderboardClans({
            sort: clanSort,
            limit: PAGE_SIZE,
            offset,
          });
          rows = res.rows as RowOf<T>[];
        }
        return rows;
      } catch {
        return null;
      }
    },
    [api, tab, period, clanSort],
  );

  useEffect(() => {
    let cancelled = false;
    setState({ rows: [], loading: true, error: null, hasMore: false });
    (async () => {
      const rows = await fetchPage(0);
      if (cancelled) return;
      if (rows === null) {
        setState({
          rows: [],
          loading: false,
          error: 'Could not load leaderboard.',
          hasMore: false,
        });
        return;
      }
      setState({ rows, loading: false, error: null, hasMore: rows.length === PAGE_SIZE });
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    (async () => {
      // Use the most recent rows count as the offset — captured at
      // call time, not stale closure.
      let currentLength = 0;
      setState((s) => {
        currentLength = s.rows.length;
        return s;
      });
      const more = await fetchPage(currentLength);
      if (more === null) {
        setState((s) => ({ ...s, loading: false, error: 'Could not load more.' }));
        return;
      }
      setState((s) => ({
        rows: [...s.rows, ...more] as RowOf<T>[],
        loading: false,
        error: null,
        hasMore: more.length === PAGE_SIZE,
      }));
    })();
  }, [fetchPage]);

  return { state, loadMore };
}
