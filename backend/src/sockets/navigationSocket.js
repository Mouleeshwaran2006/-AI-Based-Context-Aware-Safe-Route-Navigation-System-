const Journey = require("../models/Journey");
const monitor = require("../services/journeyMonitor");
const { locationUpdate } = require("../validation/schemas");

const MIN_UPDATE_INTERVAL_MS = 800;
const OBJECT_ID = /^[a-f\d]{24}$/i;

function registerNavigationSocket(io, socket) {
  const joined = new Set();
  let lastUpdateAt = 0;

  socket.emit("connection:ready", { connected: true });

  // The client joins ITS OWN journey room; ownership is checked in the database
  socket.on("journey:join", async (data, ack) => {
    try {
      const journeyId = data?.journeyId;
      if (typeof journeyId !== "string" || !OBJECT_ID.test(journeyId)) throw new Error("invalid journey");
      const journey = await Journey.findOne({ _id: journeyId, user: socket.data.userId, status: "active" });
      if (!journey) throw new Error("journey not found");
      socket.join(`journey:${journeyId}`);
      joined.add(journeyId);
      if (!monitor.has(journeyId)) monitor.register(journey);
      if (typeof ack === "function") ack({ ok: true, monitoring: monitor.get(journeyId).coords.length >= 2 });
    } catch (error) {
      if (typeof ack === "function") ack({ ok: false, message: error.message });
    }
  });

  socket.on("location:update", async (data) => {
    const nowMs = Date.now();
    if (nowMs - lastUpdateAt < MIN_UPDATE_INTERVAL_MS) return;
    lastUpdateAt = nowMs;

    const parsed = locationUpdate.safeParse(data);
    if (!parsed.success || !joined.has(parsed.data.journeyId)) return;
    const { journeyId, ...loc } = parsed.data;
    try {
      await monitor.handleLocation(journeyId, loc, (event, payload) => io.to(`journey:${journeyId}`).emit(event, payload));
    } catch (error) {
      console.error("journey monitor error:", error.message);
      socket.emit("journey:monitor_error", { message: "Live safety monitoring hit a problem. Navigation continues." });
    }
  });

  // Asks the app to show the "how does this road feel?" prompt for the road just entered
  socket.on("navigation:turn_taken", (data) => {
    const { journeyId, turnIndex, roadName, maneuver } = data || {};
    if (typeof journeyId !== "string" || !joined.has(journeyId)) return;
    socket.emit("safety:prompt_feedback", {
      journeyId,
      turnIndex: Number.isInteger(turnIndex) ? turnIndex : 0,
      roadName: String(roadName || "Current road").slice(0, 200),
      maneuver: String(maneuver || "turn").slice(0, 40),
    });
  });

  socket.on("journey:leave", (data) => {
    const id = data?.journeyId;
    if (joined.delete(id)) {
      socket.leave(`journey:${id}`);
      monitor.unregister(id);
    }
  });

  socket.on("disconnect", () => {
    for (const id of joined) monitor.unregister(id);
  });
}

module.exports = registerNavigationSocket;
