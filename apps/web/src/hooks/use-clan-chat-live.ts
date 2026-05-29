'use client';

import { useAuth } from '@clerk/nextjs';
import type { ClanMessageDTO } from '@stockwars/api-client';
import { useEffect, useRef } from 'react';
import { type Socket, io } from 'socket.io-client';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// Single shared connection to /clan-chat per tab. Multiplexes
// per-clan listeners on top, same pattern as use-stock-live.
let socket: Socket | null = null;
const activeSubscriptions = new Set<string>();

type Listener = (message: ClanMessageDTO) => void;
const listenersByClan = new Map<string, Set<Listener>>();

function ensureSocket(getToken: () => Promise<string | null>): Socket {
  if (socket) return socket;
  socket = io(`${API_URL}/clan-chat`, {
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    reconnection: true,
  });

  socket.on('connect', () => {
    for (const clanId of activeSubscriptions) {
      socket?.emit('subscribe:clan', { clanId });
    }
  });

  socket.on('clan-message:new', (payload: { message: ClanMessageDTO }) => {
    const listeners = listenersByClan.get(payload.message.clanId);
    if (!listeners) return;
    for (const listener of listeners) listener(payload.message);
  });

  return socket;
}

/**
 * Subscribe to live clan-chat events for a single clan. Mirrors the
 * useStockLive shape — one shared socket per tab, listeners
 * multiplexed by clan id, subscriptions replayed on reconnect.
 */
export function useClanChatLive(
  clanId: string | null,
  onMessage: (message: ClanMessageDTO) => void,
): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onMessage);
  callbackRef.current = onMessage;

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    if (!clanId) return;

    const s = ensureSocket(() => getToken());
    const listener: Listener = (message) => callbackRef.current(message);

    let listeners = listenersByClan.get(clanId);
    if (!listeners) {
      listeners = new Set();
      listenersByClan.set(clanId, listeners);
    }
    listeners.add(listener);

    activeSubscriptions.add(clanId);
    if (s.connected) {
      s.emit('subscribe:clan', { clanId });
    }

    return () => {
      const set = listenersByClan.get(clanId);
      if (set) {
        set.delete(listener);
        if (set.size === 0) {
          listenersByClan.delete(clanId);
          activeSubscriptions.delete(clanId);
          if (s.connected) s.emit('unsubscribe:clan', { clanId });
        }
      }
    };
  }, [clanId, isLoaded, isSignedIn, getToken]);
}
