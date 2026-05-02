'use client';

import { useAuth } from '@clerk/nextjs';
import type { NotificationDTO, NotificationNewEvent } from '@stockwars/api-client';
import { useEffect, useRef } from 'react';
import { type Socket, io } from 'socket.io-client';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

let socket: Socket | null = null;
type Listener = (notification: NotificationDTO) => void;
const listeners = new Set<Listener>();

function ensureNotificationsSocket(getToken: () => Promise<string | null>): Socket {
  if (socket) return socket;
  socket = io(`${API_URL}/notifications`, {
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    reconnection: true,
  });
  socket.on('notification:new', (payload: NotificationNewEvent) => {
    for (const listener of listeners) listener(payload.notification);
  });
  return socket;
}

/**
 * Subscribe to live notification:new events. The user-scoped socket
 * room is joined automatically at handshake (server-side), so the
 * client doesn't need to send a subscribe message — just register a
 * listener.
 */
export function useNotificationsLive(onNotification: (n: NotificationDTO) => void): void {
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const callbackRef = useRef(onNotification);
  callbackRef.current = onNotification;

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    ensureNotificationsSocket(() => getToken());
    const listener: Listener = (n) => callbackRef.current(n);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [isLoaded, isSignedIn, getToken]);
}
