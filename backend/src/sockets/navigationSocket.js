const mongoose = require("mongoose");
const CrowdReport = require("../models/CrowdReport");
const Journey = require("../models/Journey");

/**
 * Registers real-time navigation and safety feedback event handlers.
 */
function registerNavigationSocket(io, socket) {
  socket.emit("connection:ready", {
    connected: true,
    message: "Connected to SafeRoute real-time server.",
  });

  // Client joins active journey room
  socket.on("journey:join", (data) => {
    if (!data || typeof data.journeyId !== "string") {
      return;
    }
    socket.join(`journey:${data.journeyId}`);
    console.log(`Socket ${socket.id} joined journey:${data.journeyId}`);
  });

  // Client notifies that user has made a direction change / turn
  socket.on("navigation:turn_taken", (data) => {
    const { journeyId, turnIndex, roadName, maneuver, location } = data || {};
    // Emit prompt event back so the app displays the safety popup
    socket.emit("safety:prompt_feedback", {
      journeyId,
      turnIndex: turnIndex || 0,
      roadName: roadName || "Turned Road",
      maneuver: maneuver || "turn",
      location,
      timestamp: new Date().toISOString(),
    });
  });

  // Client submits road safety feedback immediately via socket
  socket.on("feedback:submit", async (feedbackData, callback) => {
    try {
      const {
        journeyId,
        roadName = "Current Road",
        turnIndex = 0,
        maneuver = "turn",
        safetyScore = 4,
        safetyLevel = "safe",
        lighting = "well_lit",
        roadCondition = "good",
        crowdLevel = "moderate",
        tags = [],
        comment = "",
        location,
      } = feedbackData || {};

      let coordinates = [80.2707, 13.0827];
      if (location) {
        if (Array.isArray(location.coordinates)) {
          coordinates = location.coordinates;
        } else if (Number.isFinite(location.longitude) && Number.isFinite(location.latitude)) {
          coordinates = [location.longitude, location.latitude];
        }
      }

      const payload = {
        journeyId: journeyId || undefined,
        roadName,
        turnIndex: Number(turnIndex),
        maneuver,
        safetyScore: Number(safetyScore),
        safetyLevel,
        lighting,
        roadCondition,
        crowdLevel,
        tags: Array.isArray(tags) ? tags : [],
        comment: typeof comment === "string" ? comment.trim() : "",
        location: {
          type: "Point",
          coordinates,
        },
        reportedAt: new Date(),
      };

      let saved = null;
      if (mongoose.connection.readyState === 1) {
        try {
          saved = await CrowdReport.create(payload);

          if (journeyId) {
            await Journey.findByIdAndUpdate(journeyId, {
              $push: { feedbacks: saved._id },
            }).catch(() => null);
          }
        } catch {
          // fallback
        }
      }

      if (!saved) {
        saved = {
          ...payload,
          _id: `sock-fb-${Date.now()}`,
          createdAt: new Date(),
        };
      }

      // Acknowledge sender
      if (typeof callback === "function") {
        callback({ success: true, feedback: saved });
      }
      socket.emit("feedback:saved", { success: true, feedback: saved });

      // Broadcast immediately to everyone on the app
      io.emit("feedback:new", saved);
      io.emit("safety:update", {
        roadName,
        safetyScore: Number(safetyScore),
        safetyLevel,
        location: coordinates,
        timestamp: new Date().toISOString(),
      });

      if (journeyId) {
        io.to(`journey:${journeyId}`).emit("journey:feedback_added", saved);
      }
    } catch (err) {
      console.error("Error processing socket feedback:", err);
      if (typeof callback === "function") {
        callback({ success: false, error: err.message });
      }
    }
  });

  socket.on("location:update", (data) => {
    if (data?.journeyId) {
      socket.to(`journey:${data.journeyId}`).emit("location:changed", data);
    }
  });

  socket.on("disconnect", () => {
    // disconnected
  });
}

module.exports = registerNavigationSocket;
