const mongoose = require("mongoose");
const Journey = require("../models/Journey");
const CrowdReport = require("../models/CrowdReport");
const ApiError = require("../utils/ApiError");

let inMemoryJourneys = [];

async function createJourney(req, res, next) {
  try {
    const {
      source,
      destination,
      selectedRouteId,
      routeName,
      safetyScore = 85,
      riskLevel = "LOWER",
      distanceMeters,
      durationSeconds,
      steps = [],
    } = req.body || {};

    if (!source || !destination) {
      throw new ApiError(400, "Source and destination coordinates are required.");
    }

    const journeyData = {
      user: req.user?._id || undefined,
      userEmail: req.user?.email || "guest@saferoute.local",
      source,
      destination,
      selectedRouteId: selectedRouteId || "route-1",
      routeName: routeName || "Route A",
      safetyScore: Number(safetyScore),
      riskLevel,
      distanceMeters: Number(distanceMeters) || 5000,
      durationSeconds: Number(durationSeconds) || 900,
      steps,
      status: "active",
      startedAt: new Date(),
    };

    let saved = null;
    if (mongoose.connection.readyState === 1) {
      try {
        saved = await Journey.create(journeyData);
      } catch {
        // fallback
      }
    }

    if (!saved) {
      saved = {
        ...journeyData,
        _id: `journey-${Date.now()}`,
        feedbacks: [],
        createdAt: new Date(),
      };
      inMemoryJourneys.unshift(saved);
    }

    res.status(201).json({
      success: true,
      message: "Journey created successfully.",
      journey: saved,
    });
  } catch (error) {
    next(error);
  }
}

async function getJourneyHistory(req, res, next) {
  try {
    const query = {};
    if (req.user?._id) {
      query.user = req.user._id;
    }

    let journeys = [];
    if (mongoose.connection.readyState === 1) {
      try {
        journeys = await Journey.find(query)
          .populate("feedbacks")
          .sort({ createdAt: -1 })
          .limit(20)
          .lean();
      } catch {
        // fallback
      }
    }

    if (journeys.length === 0) {
      journeys = inMemoryJourneys;
    }

    res.status(200).json({
      success: true,
      journeys,
    });
  } catch (error) {
    next(error);
  }
}

async function getJourneyById(req, res, next) {
  try {
    const { id } = req.params;
    let journey = null;
    if (mongoose.connection.readyState === 1) {
      try {
        journey = await Journey.findById(id).populate("feedbacks").lean();
      } catch {
        // fallback
      }
    }

    if (!journey) {
      journey = inMemoryJourneys.find((j) => String(j._id) === id);
    }

    if (!journey) {
      throw new ApiError(404, "Journey not found.");
    }

    res.status(200).json({
      success: true,
      journey,
    });
  } catch (error) {
    next(error);
  }
}

async function updateJourney(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    let updated = null;
    if (mongoose.connection.readyState === 1) {
      try {
        updated = await Journey.findByIdAndUpdate(
          id,
          {
            ...(status ? { status } : {}),
            ...(status === "completed" || status === "cancelled" ? { endedAt: new Date() } : {}),
          },
          { new: true }
        );
      } catch {
        // fallback
      }
    }

    if (!updated) {
      const match = inMemoryJourneys.find((j) => String(j._id) === id);
      if (match) {
        if (status) match.status = status;
        if (status === "completed" || status === "cancelled") match.endedAt = new Date();
        updated = match;
      }
    }

    res.status(200).json({
      success: true,
      journey: updated || { _id: id, status },
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createJourney,
  getJourneyHistory,
  getJourneyById,
  updateJourney,
};
