import { io, type Socket } from 'socket.io-client';

const socketURL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/api\/?$/, '') ||
  'http://localhost:5000';

let socket: Socket | null = null;

export function connectSocket(accessToken?: string): Socket {
  if (socket?.connected) {
    return socket;
  }

  socket = io(socketURL, {
    autoConnect: true,
    transports: ['websocket'],
    auth: accessToken ? { token: accessToken } : {},
  });

  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
}
