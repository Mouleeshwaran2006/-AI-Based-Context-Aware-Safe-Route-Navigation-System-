import { io, type Socket } from 'socket.io-client';
import { auth } from './auth';

const socketURL =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/api\/?$/, '') ||
  'http://localhost:5000';

let socket: Socket | null = null;

/**
 * One shared, authenticated connection. The token is fetched fresh on every (re)connect,
 * so an expired token never leaves the app stuck.
 */
export function connectSocket(): Socket {
  if (socket) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(socketURL, {
    autoConnect: true,
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelayMax: 5000,
    auth: (callback) => {
      const user = auth.currentUser;
      if (!user) {
        callback({});
        return;
      }
      user
        .getIdToken()
        .then((token) => callback({ token }))
        .catch(() => callback({}));
    },
  });

  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
}
