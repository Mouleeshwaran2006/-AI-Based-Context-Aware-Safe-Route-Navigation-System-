const registerNavigationSocket = require("./navigationSocket");

let ioInstance = null;

function registerSocketHandlers(io) {
  ioInstance = io;
  io.on("connection", (socket) => {
    console.log("Client connected:", socket.id);
    registerNavigationSocket(io, socket);
  });
}

function getSocketIO() {
  return ioInstance;
}

module.exports = registerSocketHandlers;
module.exports.getSocketIO = getSocketIO;
