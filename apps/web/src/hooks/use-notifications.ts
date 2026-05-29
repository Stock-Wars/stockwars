'use client';

import { useAuth } from '@clerk/nextjs';
import type { NotificationDTO, NotificationNewEvent } from '@stockwars/api-client';
import { useEffect, useRef } from 'react';
import { type Socket, io } from 'socket.io-client';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/**
 * Module-level socket singleton. Keyed by `currentUserId` so that
 * when the auth user changes (sign-out, account switch, guest-to-
 * claim) the prior socket is fully torn down before a new one is
 * created. Without this teardown, the server-side socket still has
 * `socket.data.userId` bound to the original account's room — so
 * notifications meant for the previous account leak into the new
 * account's UI even though the JWT has changed.
 */
let socket: Socket | null = null;
let currentUserId: string | null = null;
type Listener = (notification: NotificationDTO) => void;
const listeners = new Set<Listener>();

function disposeSocket(): void {
  if (!socket) return;
  try {
    socket.removeAllListeners();
    socket.disconnect();
  } catch {
    // best-effort — we're discarding the instance anyway
  }
  socket = null;
  currentUserId = null;
}

function ensureNotificationsSocket(userId: string, getToken: () => Promise<string | null>): Socket {
  // Auth identity changed since the socket was opened — discard the
  // stale connection so the new one joins the correct user room.
  if (socket && currentUserId !== userId) disposeSocket();
  if (socket) return socket;

  const next = io(`${API_URL}/notifications`, {
    auth: async (cb) => {
      const token = await getToken();
      cb({ token: token ?? '' });
    },
    reconnection: true,
  });
  next.on('notification:new', (payload: NotificationNewEvent) => {
    for (const listener of listeners) listener(payload.notification);
  });
  socket = next;
  currentUserId = userId;
  return next;
}

/**
 * Subscribe to live notification:new events. The user-scoped socket
 * room is joined automatically at handshake (server-side), so the
 * client doesn't need to send a subscribe message — just register a
 * listener.
 */
export function useNotificationsLive(onNotification: (n: NotificationDTO) => void): void {
  const { getToken, isLoaded, isSignedIn, userId } = useAuth();
  const callbackRef = useRef(onNotification);
  callbackRef.current = onNotification;

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !userId) {
      // Signed out: kill the socket so the next signed-in session
      // gets a fresh handshake instead of inheriting this room.
      disposeSocket();
      return;
    }
    ensureNotificationsSocket(userId, () => getToken());
    const listener: Listener = (n) => callbackRef.current(n);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [isLoaded, isSignedIn, userId, getToken]);
}
