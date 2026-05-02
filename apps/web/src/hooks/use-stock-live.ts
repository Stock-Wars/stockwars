'use client';

import { useAuth } from '@clerk/nextjs';
import type {
  CommentDeletedEvent,
  CommentNewEvent,
  ReactionChangedEvent,
} from '@stockwars/api-client';
import { useEffect, useRef } from 'react';
import { type Socket, io } from 'socket.io-client';

/**
 * Server payload for the `stock:updated` event. Cents fields ride the wire as
 * strings so BigInt survives JSON; the consumer parses them back at the call
 * site (or feeds them straight into formatPrice/formatDollars which both take
 * strings already).
 */
export type StockUpdatePayload = {
  stockId: string;
  cashIn: string;
  sharesOut: string;
  priceCents: string;
  marketCapCents: string;
  /** 0-10000, basis points of LISTING_THRESHOLD_CENTS reached. */
  listingProgressBps: number;
  holderCount: number;
  volume24hCents: string;
  /**
   * cashIn high-water mark — clients recompute athPriceCentiCents off this
   * via the same priceCentiCents helper the server uses, preserving
   * sub-penny precision on early-curve stocks.
   */
  maxCashInCents: string;
  /** Integer-cents form for any consumer that doesn't want to recompute. */
  athPriceCents: string;
  /** Integer cents from PriceHistory ~24h ago, or null when stock < 24h old. */
  priceCents24hAgo: string | null;
  latestTrade: {
    id: string;
    userId: string;
    username: string;
    side: 'BUY' | 'SELL';
    totalCents: string;
    timestamp: string;
  };
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// One shared connection per browser tab — opening a socket per stock would
// blow through the per-origin connection limit on busy users. Subscriptions
// are tracked in a module-level Set so we can replay them on reconnect.
let socket: Socket | null = null;
const activeSubscriptions = new Set<string>();

type Listener = (payload: StockUpdatePayload) => void;
const listenersByStock = new Map<string, Set<Listener>>();

type CommentListener = (
  event: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent,
) => void;
const commentListenersByStock = new Map<string, Set<CommentListener>>();

function ensureSocket(getToken: () => Promise<string | null>): Socket {
  if (socket) return socket;
  socket = io(`${API_URL}/stocks`, {
    // Async auth: socket.io will call this every (re)connect attempt, so
    // a refreshed Clerk token after expiry is picked up automatically.
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    // Defaults are sensible — auto-reconnect with backoff.
    reconnection: true,
  });

  socket.on('connect', () => {
    // Replay any active subscriptions after a (re)connect. Without this,
    // a brief network blip would silently drop the user from every stock
    // room they were watching.
    for (const stockId of activeSubscriptions) {
      socket?.emit('subscribe:stock', { stockId });
    }
  });

  socket.on('stock:updated', (payload: StockUpdatePayload) => {
    const listeners = listenersByStock.get(payload.stockId);
    if (!listeners) return;
    for (const listener of listeners) listener(payload);
  });

  socket.on('comment:new', (payload: CommentNewEvent) => {
    const listeners = commentListenersByStock.get(payload.stockId);
    if (!listeners) return;
    for (const listener of listeners) listener(payload);
  });

  socket.on('comment:deleted', (payload: CommentDeletedEvent) => {
    const listeners = commentListenersByStock.get(payload.stockId);
    if (!listeners) return;
    for (const listener of listeners) listener(payload);
  });

  socket.on('reaction:changed', (payload: ReactionChangedEvent) => {
    const listeners = commentListenersByStock.get(payload.stockId);
    if (!listeners) return;
    for (const listener of listeners) listener(payload);
  });

  return socket;
}

/**
 * Subscribe to live updates for one stock. The hook maintains a single
 * shared socket connection across the tab and multiplexes per-stock
 * listeners on top, so a page that mounts the hook for stock A and another
 * region that mounts it for stock B both share one WebSocket.
 *
 * The `onUpdate` callback is captured in a ref so the caller doesn't need
 * to memoize it — the effect only re-runs when stockId changes.
 */
export function useStockLive(
  stockId: string | null,
  onUpdate: (payload: StockUpdatePayload) => void,
): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    if (!stockId) return;

    const s = ensureSocket(() => getToken());
    const listener: Listener = (payload) => callbackRef.current(payload);

    let listeners = listenersByStock.get(stockId);
    if (!listeners) {
      listeners = new Set();
      listenersByStock.set(stockId, listeners);
    }
    listeners.add(listener);

    activeSubscriptions.add(stockId);
    if (s.connected) {
      s.emit('subscribe:stock', { stockId });
    }
    // If not connected yet, the `connect` handler above will replay the
    // subscription once the handshake completes.

    return () => {
      const set = listenersByStock.get(stockId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          listenersByStock.delete(stockId);
          activeSubscriptions.delete(stockId);
          if (s.connected) s.emit('unsubscribe:stock', { stockId });
        }
      }
    };
  }, [stockId, isLoaded, isSignedIn, getToken]);
}

/**
 * Subscribe to per-stock comment events on the same shared socket as
 * `useStockLive`. The unsubscribe-on-empty logic doesn't apply here —
 * the room subscription is owned by `useStockLive` (or any other
 * subscriber). If a page mounts only this hook, it still works because
 * `subscribe:stock` is called.
 */
export function useStockComments(
  stockId: string | null,
  onEvent: (event: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent) => void,
): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    if (!stockId) return;

    const s = ensureSocket(() => getToken());
    const listener: CommentListener = (event) => callbackRef.current(event);

    let listeners = commentListenersByStock.get(stockId);
    if (!listeners) {
      listeners = new Set();
      commentListenersByStock.set(stockId, listeners);
    }
    listeners.add(listener);

    activeSubscriptions.add(stockId);
    if (s.connected) {
      s.emit('subscribe:stock', { stockId });
    }

    return () => {
      const set = commentListenersByStock.get(stockId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) commentListenersByStock.delete(stockId);
      }
      // Note: we don't unsubscribe from the room here because
      // useStockLive may still hold a subscription. The room cleanup
      // happens when the price-listener set empties.
    };
  }, [stockId, isLoaded, isSignedIn, getToken]);
}
