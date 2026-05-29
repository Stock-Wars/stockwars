import { useSyncExternalStore } from 'react';

/**
 * Module-level like-state cache shared across every `<LikeButton>`
 * mount. Fixes the bug where a like fired from the stock-detail
 * page didn't propagate to the corresponding StockCard in the
 * Markets feed (and vice-versa), because each LikeButton kept its
 * own local state seeded from possibly-stale props.
 *
 * The store is keyed by `stockId`. Every LikeButton:
 *   1. On mount, seeds the entry with whatever `liked` / `count`
 *      the parent passed in (its discovery-feed snapshot).
 *   2. Reads + renders from the store via `useLikeState`.
 *   3. On toggle, optimistically writes the new pair to the store
 *      (which broadcasts to every other subscriber for the same
 *      `stockId`), then commits the server's truth.
 *   4. On API failure, writes the rollback back to the store.
 *
 * Storage is a plain in-memory Map — process-scoped. A reload of
 * the JS bundle (or app cold-start) re-seeds from the first
 * LikeButton that mounts for each stock, which is correct because
 * those props are the freshest server snapshot the parent had.
 */

type LikeState = { liked: boolean; count: number };

const cache = new Map<string, LikeState>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}

export function getLikeState(stockId: string): LikeState | undefined {
  return cache.get(stockId);
}

export function setLikeState(stockId: string, state: LikeState): void {
  cache.set(stockId, state);
  notify();
}

export function subscribeLikeStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * React hook — returns the current like state for a stock, falling
 * back to `fallback` if nothing is in the store yet. The `seed`
 * variant below is the one LikeButton should actually call: it
 * also writes the fallback into the store on first read so future
 * subscribers see it.
 */
export function useLikeState(stockId: string, fallback: LikeState): LikeState {
  const subscribe = subscribeLikeStore;
  const getSnapshot = () => cache.get(stockId);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return state ?? fallback;
}

/**
 * Ensure the store has a row for this stock. If it doesn't, seed
 * it from `initial` (the latest server snapshot the caller has).
 * If it does, prefer the cached value — that's a write from another
 * LikeButton that's strictly newer than this caller's props.
 *
 * Idempotent and cheap to call on every render; the inner write
 * short-circuits when the cache already has an entry.
 */
export function ensureLikeStateSeeded(stockId: string, initial: LikeState): void {
  if (cache.has(stockId)) return;
  cache.set(stockId, initial);
  // No notify — first seed of a key never has prior subscribers
  // that care; the new read inside `useLikeState` will pick this
  // up on the same render via `getSnapshot`.
}
