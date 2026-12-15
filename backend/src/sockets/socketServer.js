const { verifyIdToken } = require("../middleware/auth.middleware");
const User = require("../models/User");
const registerNavigationSocket = require("./navigationSocket");

let ioInstance = null;
const getIO = () => ioInstance;

function registerSocketHandlers(io) {
  ioInstance = io;

  // Every socket must present a valid token: there are no anonymous or "guest" sockets.
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token || typeof token !== "string") return next(new Error("unauthorized"));
      const firebaseUser = await verifyIdToken(token);
      const user = await User.findOne({ firebaseUid: firebaseUser.uid }).select("_id").lean();
      if (!user) return next(new Error("unauthorized"));
      socket.data.userId = String(user._id);
      return next();
    } catch {
      return next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.join("safety:public");
    registerNavigationSocket(io, socket);
  });
}

module.exports = { registerSocketHandlers, getIO };
