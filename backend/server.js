const http = require('http');
const { Server } = require('socket.io');
const environment = require('./src/config/environment');
const app = require('./src/app');
const registerSocketHandlers = require('./src/sockets/socketServer');

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: environment.corsOrigin },
});

registerSocketHandlers(io);

server.listen(environment.port, () => {
  console.log(`Backend listening on port ${environment.port}`);
});
