const registerNavigationSocket = require("./navigationSocket");

function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);
    registerNavigationSocket(io, socket);
  });
}

module.exports = registerSocketHandlers;
