import type { Server as SocketIOServer } from 'socket.io';

let ioInstance: SocketIOServer | null = null;

/**
 * Module-level singleton so deeply-nested services (trades, balance changes)
 * can broadcast without taking the io instance as a parameter. server.ts
 * sets it during startup; tests leave it null and broadcastStockUpdate
 * silently no-ops.
 */
export function setIO(io: SocketIOServer): void {
  ioInstance = io;
}

export function getIO(): SocketIOServer | null {
  return ioInstance;
}
