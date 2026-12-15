const http = require("http");
const { Server } = require("socket.io");

const app = require("./src/app");
const connectDatabase = require("./src/config/database");
const environment = require("./src/config/environment");
const { registerSocketHandlers } = require("./src/sockets/socketServer");

async function startServer() {
  // Connect to MongoDB before accepting requests
  await connectDatabase();

  const httpServer = http.createServer(app);

  const io = new Server(httpServer, {
    cors: {
      origin: environment.corsOrigins,
      methods: ["GET", "POST"],
    },
  });

  registerSocketHandlers(io);

  if (environment.allowInsecureDevAuth) {
    console.warn("WARNING: ALLOW_INSECURE_DEV_AUTH is on - 'Bearer dev:<email>' tokens are accepted. Local testing only.");
  }

  httpServer.listen(environment.port, "0.0.0.0", () => {
    console.log(`SafeRoute backend running on port ${environment.port}`);
    console.log(
      `Health endpoint: http://localhost:${environment.port}/health`
    );
  });
}

startServer().catch((error) => {
  console.error("Failed to start SafeRoute backend:", error.message);
  process.exit(1);
});
