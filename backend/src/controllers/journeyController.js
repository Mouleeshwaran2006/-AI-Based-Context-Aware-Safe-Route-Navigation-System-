const Journey = require("../models/Journey");
const ApiError = require("../utils/ApiError");
const { getSocketIO } = require("../services/dynamicRouteService");
const { assessRoutesWithContext } = require("../services/safety.service");
const { getRouteAlternatives } = require("../services/maps.service");

async function startJourney(req, res, next) {
  try {
    const {
      source,
      destination,
      selectedRouteId,
      encodedPolyline,
      routeCoordinates,
      safetyScore,
      riskLevel,
    } = req.body || {};

    if (!source?.latitude || !source?.longitude || !destination?.latitude || !destination?.longitude) {
      throw new ApiError(400, "Source and destination coordinates are required.");
    }

    // Cancel any existing active journeys for this user
    await Journey.updateMany(
      { user: req.user._id, status: "active" },
      { $set: { status: "cancelled", endedAt: new Date() } }
    );

    const journey = await Journey.create({
      user: req.user._id,
      source,
      destination,
      currentLocation: {
        latitude: source.latitude,
        longitude: source.longitude,
        updatedAt: new Date(),
      },
      selectedRouteId: selectedRouteId || "route-1",
      encodedPolyline,
      routeCoordinates: Array.isArray(routeCoordinates) ? routeCoordinates : [],
      safetyScore: Number.isFinite(safetyScore) ? safetyScore : null,
      riskLevel: riskLevel || "UNKNOWN",
      status: "active",
      startedAt: new Date(),
    });

    const io = getSocketIO();
    if (io) {
      io.to(`user:${req.user._id}`).emit("journey:started", {
        journeyId: journey._id,
        status: "active",
      });
    }

    res.status(201).json({
      success: true,
      message: "Journey started and live safety monitoring active.",
      journey,
    });
  } catch (error) {
    next(error);
  }
}

async function getActiveJourney(req, res, next) {
  try {
    const journey = await Journey.findOne({
      user: req.user._id,
      status: "active",
    }).sort({ startedAt: -1 });

    res.status(200).json({
      success: true,
      journey: journey || null,
    });
  } catch (error) {
    next(error);
  }
}

async function updateJourneyLocation(req, res, next) {
  try {
    const { id } = req.params;
    const { latitude, longitude } = req.body || {};

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new ApiError(400, "Valid latitude and longitude are required.");
    }

    const journey = await Journey.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!journey) {
      throw new ApiError(404, "Journey not found.");
    }

    journey.currentLocation = {
      latitude: lat,
      longitude: lng,
      updatedAt: new Date(),
    };

    await journey.save();

    const io = getSocketIO();
    if (io) {
      io.to(`journey:${journey._id}`).emit("location:updated", {
        journeyId: journey._id,
        latitude: lat,
        longitude: lng,
      });
    }

    res.status(200).json({
      success: true,
      journey,
    });
  } catch (error) {
    next(error);
  }
}

async function reassessJourney(req, res, next) {
  try {
    const { id } = req.params;

    const journey = await Journey.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!journey) {
      throw new ApiError(404, "Journey not found.");
    }

    const currentOrigin = journey.currentLocation?.latitude
      ? {
          latitude: journey.currentLocation.latitude,
          longitude: journey.currentLocation.longitude,
        }
      : journey.source;

    // Recalculate routes from current position to destination
    const rawRoutes = await getRouteAlternatives(currentOrigin, journey.destination);
    const assessedRoutes = await assessRoutesWithContext(rawRoutes, {
      origin: currentOrigin,
      destination: journey.destination,
    });

    const recommended = assessedRoutes.find((r) => r.isRecommended) || assessedRoutes[0];

    journey.lastReassessedAt = new Date();
    if (recommended) {
      journey.safetyScore = recommended.safetyScore;
      journey.riskLevel = recommended.riskLevel;
    }
    await journey.save();

    res.status(200).json({
      success: true,
      journey,
      routes: assessedRoutes,
      recommendedRouteId: recommended?.id,
    });
  } catch (error) {
    next(error);
  }
}

async function endJourney(req, res, next) {
  try {
    const { id } = req.params;

    const journey = await Journey.findOne({
      _id: id,
      user: req.user._id,
    });

    if (!journey) {
      throw new ApiError(404, "Journey not found.");
    }

    journey.status = "completed";
    journey.endedAt = new Date();
    await journey.save();

    const io = getSocketIO();
    if (io) {
      io.to(`journey:${journey._id}`).emit("journey:ended", {
        journeyId: journey._id,
        status: "completed",
      });
    }

    res.status(200).json({
      success: true,
      message: "Journey safely completed.",
      journey,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  startJourney,
  getActiveJourney,
  updateJourneyLocation,
  reassessJourney,
  endJourney,
};
