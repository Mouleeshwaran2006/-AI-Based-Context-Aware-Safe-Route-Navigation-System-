/**
 * Registers per-socket navigation event handlers.
 *
 * SECURITY NOTE: journey:join is unprotected for development only.
 * Before production, verify the Firebase token via socket middleware
 * and confirm the user owns the requested journey.
 */
function registerNavigationSocket(io, socket) {
  socket.emit("connection:ready", {
    connected: true,
    message: "Connected to the SafeRoute real-time server.",
  });

  socket.on("journey:join", (data) => {
    if (!data || typeof data.journeyId !== "string") {
      return;
    }
    socket.join(`journey:${data.journeyId}`);
    console.log(`Socket ${socket.id} joined journey:${data.journeyId}`);
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
  });
}

module.exports = registerNavigationSocket;
