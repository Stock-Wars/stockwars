import { useAuth } from '@clerk/clerk-expo';
import type {
  CommentDeletedEvent,
  CommentNewEvent,
  NotificationDTO,
  NotificationNewEvent,
  ReactionChangedEvent,
} from '@stockwars/api-client';
import { useEffect, useRef } from 'react';
import { type Socket, io } from 'socket.io-client';
import { apiBaseUrl } from './env';

/**
 * Server payload for the `stock:updated` broadcast. Mirror of
 * apps/web/src/hooks/use-stock-live.ts — Cents fields are JSON strings
 * (BigInt-safe), the client converts at read time.
 */
export type StockUpdatePayload = {
  stockId: string;
  cashIn: string;
  sharesOut: string;
  priceCents: string;
  marketCapCents: string;
  listingProgressBps: number;
  holderCount: number;
  volume24hCents: string;
  maxCashInCents: string;
  athPriceCents: string;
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

// One shared socket per app process per namespace. Server-side this
// matches the web's pattern — Stock Wars expects a single connection
// per user per namespace, not per-screen.
let stocksSocket: Socket | null = null;
const stockListeners = new Map<string, Set<(p: StockUpdatePayload) => void>>();
const commentListeners = new Map<
  string,
  Set<(e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent) => void>
>();
const activeRooms = new Set<string>();

function ensureStocksSocket(getToken: () => Promise<string | null>): Socket {
  if (stocksSocket) return stocksSocket;
  const next = io(`${apiBaseUrl}/stocks`, {
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    transports: ['websocket'],
    reconnection: true,
  });
  next.on('connect', () => {
    for (const stockId of activeRooms) {
      next.emit('subscribe:stock', { stockId });
    }
  });
  next.on('stock:updated', (payload: StockUpdatePayload) => {
    const set = stockListeners.get(payload.stockId);
    if (!set) return;
    for (const cb of set) cb(payload);
  });
  next.on('comment:new', (payload: CommentNewEvent) => {
    const set = commentListeners.get(payload.stockId);
    if (!set) return;
    for (const cb of set) cb(payload);
  });
  next.on('comment:deleted', (payload: CommentDeletedEvent) => {
    const set = commentListeners.get(payload.stockId);
    if (!set) return;
    for (const cb of set) cb(payload);
  });
  next.on('reaction:changed', (payload: ReactionChangedEvent) => {
    const set = commentListeners.get(payload.stockId);
    if (!set) return;
    for (const cb of set) cb(payload);
  });
  stocksSocket = next;
  return next;
}

/** Subscribe to live `stock:updated` events for a single stock. */
export function useStockLive(
  stockId: string | null,
  onUpdate: (p: StockUpdatePayload) => void,
): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !stockId) return;
    const s = ensureStocksSocket(() => getToken());
    const listener = (p: StockUpdatePayload) => callbackRef.current(p);
    let bucket = stockListeners.get(stockId);
    if (!bucket) {
      bucket = new Set();
      stockListeners.set(stockId, bucket);
    }
    bucket.add(listener);
    activeRooms.add(stockId);
    if (s.connected) s.emit('subscribe:stock', { stockId });

    return () => {
      const set = stockListeners.get(stockId);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) {
        stockListeners.delete(stockId);
        activeRooms.delete(stockId);
        if (s.connected) s.emit('unsubscribe:stock', { stockId });
      }
    };
  }, [stockId, isLoaded, isSignedIn, getToken]);
}

/** Subscribe to per-stock comment events on the same shared socket. */
export function useStockComments(
  stockId: string | null,
  onEvent: (e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent) => void,
): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onEvent);
  callbackRef.current = onEvent;

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !stockId) return;
    const s = ensureStocksSocket(() => getToken());
    const listener = (e: CommentNewEvent | CommentDeletedEvent | ReactionChangedEvent) =>
      callbackRef.current(e);
    let bucket = commentListeners.get(stockId);
    if (!bucket) {
      bucket = new Set();
      commentListeners.set(stockId, bucket);
    }
    bucket.add(listener);
    activeRooms.add(stockId);
    if (s.connected) s.emit('subscribe:stock', { stockId });
    return () => {
      const set = commentListeners.get(stockId);
      if (!set) return;
      set.delete(listener);
      if (set.size === 0) commentListeners.delete(stockId);
    };
  }, [stockId, isLoaded, isSignedIn, getToken]);
}

// ---- Notifications namespace ----

let notificationsSocket: Socket | null = null;
let currentNotificationsUserId: string | null = null;
const notificationListeners = new Set<(n: NotificationDTO) => void>();

function disposeNotifications(): void {
  if (!notificationsSocket) return;
  try {
    notificationsSocket.removeAllListeners();
    notificationsSocket.disconnect();
  } catch {
    // best-effort
  }
  notificationsSocket = null;
  currentNotificationsUserId = null;
}

function ensureNotificationsSocket(userId: string, getToken: () => Promise<string | null>): Socket {
  if (notificationsSocket && currentNotificationsUserId !== userId) disposeNotifications();
  if (notificationsSocket) return notificationsSocket;
  const next = io(`${apiBaseUrl}/notifications`, {
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    transports: ['websocket'],
    reconnection: true,
  });
  next.on('notification:new', (payload: NotificationNewEvent) => {
    for (const cb of notificationListeners) cb(payload.notification);
  });
  notificationsSocket = next;
  currentNotificationsUserId = userId;
  return next;
}

export function useNotificationsLive(onNotification: (n: NotificationDTO) => void): void {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const callbackRef = useRef(onNotification);
  callbackRef.current = onNotification;
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !userId) {
      disposeNotifications();
      return;
    }
    ensureNotificationsSocket(userId, () => getToken());
    const listener = (n: NotificationDTO) => callbackRef.current(n);
    notificationListeners.add(listener);
    return () => {
      notificationListeners.delete(listener);
    };
  }, [isLoaded, isSignedIn, userId, getToken]);
}
