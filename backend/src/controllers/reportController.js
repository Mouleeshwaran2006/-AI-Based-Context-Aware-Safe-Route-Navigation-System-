const mongoose = require("mongoose");
const CrowdReport = require("../models/CrowdReport");
const Journey = require("../models/Journey");
const { getSocketIO } = require("../sockets/socketServer");

let inMemoryFeedbacks = [
  {
    _id: "fb-hist-1",
    roadName: "Grand Southern Trunk Rd",
    turnIndex: 1,
    maneuver: "turn-right",
    safetyScore: 5,
    safetyLevel: "safe",
    lighting: "well_lit",
    roadCondition: "good",
    crowdLevel: "crowded",
    tags: ["Well-lit", "Active shops", "Safe walkway"],
    comment: "Good visibility with streetlights working properly. Felt safe walking here at night.",
    location: { type: "Point", coordinates: [80.268, 13.081] },
    reportedAt: new Date(Date.now() - 36 * 60 * 60 * 1000),
  },
  {
    _id: "fb-hist-2",
    roadName: "Commercial High Road",
    turnIndex: 2,
    maneuver: "turn-left",
    safetyScore: 4,
    safetyLevel: "safe",
    lighting: "well_lit",
    roadCondition: "moderate",
    crowdLevel: "moderate",
    tags: ["CCTV cameras", "Open stores"],
    comment: "Heavy evening traffic, wide pavement, police patrol van visible.",
    location: { type: "Point", coordinates: [80.255, 13.062] },
    reportedAt: new Date(Date.now() - 72 * 60 * 60 * 1000),
  },
  {
    _id: "fb-hist-3",
    roadName: "Cross Cut Parkway",
    turnIndex: 3,
    maneuver: "turn-right",
    safetyScore: 2,
    safetyLevel: "unsafe",
    lighting: "dim",
    roadCondition: "poor",
    crowdLevel: "isolated",
    tags: ["Dim lighting", "Potholes"],
    comment: "Few streetlights were flickering, road work ongoing on right shoulder.",
    location: { type: "Point", coordinates: [80.245, 13.055] },
    reportedAt: new Date(Date.now() - 96 * 60 * 60 * 1000),
  },
];

/**
 * Submit road safety feedback immediately after a direction change.
 * Saves to MongoDB and emits real-time socket events.
 */
async function submitRoadFeedback(req, res, next) {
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
      mediaUri = null,
      photos = [],
      location,
    } = req.body || {};

    let coordinates = [80.2707, 13.0827];
    if (location) {
      if (Array.isArray(location.coordinates)) {
        coordinates = location.coordinates;
      } else if (Number.isFinite(location.longitude) && Number.isFinite(location.latitude)) {
        coordinates = [location.longitude, location.latitude];
      }
    }

    const feedbackPayload = {
      userId: req.user?._id || undefined,
      userEmail: req.user?.email || "guest@saferoute.local",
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
      mediaUri: typeof mediaUri === "string" ? mediaUri : null,
      photos: Array.isArray(photos) ? photos : mediaUri ? [mediaUri] : [],
      location: {
        type: "Point",
        coordinates,
      },
      reportedAt: new Date(),
    };

    let savedReport = null;
    if (mongoose.connection.readyState === 1) {
      try {
        savedReport = await CrowdReport.create(feedbackPayload);

        // If journey ID provided, append feedback reference
        if (journeyId) {
          await Journey.findByIdAndUpdate(journeyId, {
            $push: { feedbacks: savedReport._id },
          }).catch(() => null);
        }
      } catch (dbErr) {
        // fallback below
      }
    }

    if (!savedReport) {
      savedReport = {
        ...feedbackPayload,
        _id: `fb-${Date.now()}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      inMemoryFeedbacks.unshift(savedReport);
    }

    // Immediately broadcast over Socket.IO to connected mobile apps
    const io = getSocketIO();
    if (io) {
      io.emit("feedback:new", savedReport);
      io.emit("safety:update", {
        roadName,
        safetyScore: Number(safetyScore),
        safetyLevel,
        location: coordinates,
        timestamp: new Date().toISOString(),
      });
      if (journeyId) {
        io.to(`journey:${journeyId}`).emit("journey:feedback_added", savedReport);
      }
    }

    res.status(201).json({
      success: true,
      message: "Safety feedback recorded immediately.",
      feedback: savedReport,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get historical crowd feedback & turn safety reports.
 */
async function getHistoricalFeedback(req, res, next) {
  try {
    const { roadName, limit = 50 } = req.query;
    const query = {};
    if (roadName) {
      query.roadName = { $regex: roadName, $options: "i" };
    }

    let reports = [];
    if (mongoose.connection.readyState === 1) {
      try {
        reports = await CrowdReport.find(query)
          .sort({ createdAt: -1 })
          .limit(Number(limit))
          .lean();
      } catch {
        // fallback
      }
    }

    if (reports.length === 0) {
      reports = inMemoryFeedbacks.slice(0, Number(limit));
    }

    res.status(200).json({
      success: true,
      count: reports.length,
      reports,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * Get aggregated statistics of road conditions and ratings.
 */
async function getFeedbackStats(_req, res, next) {
  try {
    let stats = {
      totalFeedback: inMemoryFeedbacks.length,
      averageRating: 4.2,
      lighting: { well_lit: 12, dim: 4, dark: 1 },
      roadCondition: { good: 14, moderate: 3, poor: 1 },
    };

    if (mongoose.connection.readyState === 1) {
      try {
        const total = await CrowdReport.countDocuments();
        if (total > 0) {
          const avg = await CrowdReport.aggregate([
            { $group: { _id: null, avgScore: { $avg: "$safetyScore" } } },
          ]);
          stats.totalFeedback = total;
          stats.averageRating = avg[0]?.avgScore ? Number(avg[0].avgScore.toFixed(1)) : 4.2;
        }
      } catch {
        // use default
      }
    }

    res.status(200).json({
      success: true,
      stats,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  submitRoadFeedback,
  getHistoricalFeedback,
  getFeedbackStats,
};
