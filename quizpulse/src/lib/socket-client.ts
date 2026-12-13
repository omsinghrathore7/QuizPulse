'use client';

import { io, Socket } from 'socket.io-client';

let socketInstance: Socket | null = null;

export function getSocket(forceNew = false): Socket {
  if (forceNew && socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
  if (!socketInstance) {
    socketInstance = io({
      path: '/socket.io',
      withCredentials: true,
      transports: ['polling', 'websocket'],
      reconnection: true,
      reconnectionAttempts: 15,
      reconnectionDelay: 800,
    });
  }
  return socketInstance;
}

export function resetSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
