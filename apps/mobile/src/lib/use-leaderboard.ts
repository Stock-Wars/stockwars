import type {
  ClanLeaderboardRow,
  CreatorRow,
  LeaderboardPeriod,
  StockLeaderboardRow,
  TraderRow,
} from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';
import { useApi } from './api';

const PAGE_SIZE = 50;

export type LeaderboardTab = 'traders' | 'creators' | 'stocks' | 'clans';
export type ClanSort = 'networth' | 'members';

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
  refreshing: boolean;
  error: string | null;
  hasMore: boolean;
};

/**
 * Mobile port of apps/web/src/hooks/use-leaderboard.ts. Tab + period
 * together drive a cache-invalidate; pull-to-refresh re-issues the
 * head-page request. `loadMore` paginates by row-count offset (the
 * server's only supported pagination shape here).
 *
 * Clan board is intentionally skipped — Clans live behind a VIP
 * feature flag and the mobile app doesn't expose Clans yet.
 */
export function useLeaderboard<T extends LeaderboardTab>(
  tab: T,
  period: LeaderboardPeriod,
  clanSort: ClanSort = 'networth',
) {
  const api = useApi();
  const [state, setState] = useState<State<T>>({
    rows: [] as RowOf<T>[],
    loading: true,
    refreshing: false,
    error: null,
    hasMore: false,
  });

  const fetchPage = useCallback(
    async (offset: number): Promise<RowOf<T>[] | null> => {
      try {
        if (tab === 'traders') {
          const res = await api.leaderboardTraders({ period, limit: PAGE_SIZE, offset });
          return res.rows as RowOf<T>[];
        }
        if (tab === 'creators') {
          const res = await api.leaderboardCreators({ period, limit: PAGE_SIZE, offset });
          return res.rows as RowOf<T>[];
        }
        if (tab === 'stocks') {
          const res = await api.leaderboardStocks({ period, limit: PAGE_SIZE, offset });
          return res.rows as RowOf<T>[];
        }
        // 'clans' — server doesn't take a period filter (clan board
        // is global / all-time), so we ignore `period` here. The
        // sort is settable: networth ranks by total holdings,
        // members ranks by headcount.
        const res = await api.leaderboardClans({ sort: clanSort, limit: PAGE_SIZE, offset });
        return res.rows as RowOf<T>[];
      } catch (err) {
        console.warn('[stockwars] leaderboard fetch failed', err);
        return null;
      }
    },
    [api, tab, period, clanSort],
  );

  const reload = useCallback(
    async (mode: 'initial' | 'refresh') => {
      setState((prev) => ({
        ...prev,
        loading: mode === 'initial' ? true : prev.loading,
        refreshing: mode === 'refresh',
        error: null,
      }));
      const rows = await fetchPage(0);
      if (rows === null) {
        setState({
          rows: [] as RowOf<T>[],
          loading: false,
          refreshing: false,
          error: 'Could not load leaderboard.',
          hasMore: false,
        });
        return;
      }
      setState({
        rows,
        loading: false,
        refreshing: false,
        error: null,
        hasMore: rows.length === PAGE_SIZE,
      });
    },
    [fetchPage],
  );

  useEffect(() => {
    void reload('initial');
  }, [reload]);

  const refresh = useCallback(() => reload('refresh'), [reload]);

  const loadMore = useCallback(async () => {
    setState((prev) => {
      if (prev.loading || !prev.hasMore) return prev;
      return { ...prev, loading: true };
    });
    // Read the current rows length at call time.
    let currentLength = 0;
    setState((prev) => {
      currentLength = prev.rows.length;
      return prev;
    });
    const more = await fetchPage(currentLength);
    if (more === null) {
      setState((prev) => ({ ...prev, loading: false, error: 'Could not load more.' }));
      return;
    }
    setState((prev) => ({
      rows: [...prev.rows, ...more] as RowOf<T>[],
      loading: false,
      refreshing: false,
      error: null,
      hasMore: more.length === PAGE_SIZE,
    }));
  }, [fetchPage]);

  return { state, refresh, loadMore };
}
