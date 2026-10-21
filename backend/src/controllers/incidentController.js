const Incident = require("../models/Incident");
const ApiError = require("../utils/ApiError");
const { reassessActiveJourneys } = require("../services/dynamicRouteService");

const validCoordinate = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  lat >= -90 &&
  lat <= 90 &&
  lng >= -180 &&
  lng <= 180;

async function createIncident(req, res, next) {
  try {
    const { category, description, latitude, longitude, occurredAt } = req.body || {};

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (!validCoordinate(lat, lng)) {
      throw new ApiError(400, "Valid latitude and longitude coordinates are required.");
    }

    const validCategories = [
      "harassment",
      "poor_lighting",
      "unsafe_area",
      "suspicious_activity",
      "other",
    ];

    if (!category || !validCategories.includes(category)) {
      throw new ApiError(
        400,
        `Category must be one of: ${validCategories.join(", ")}`
      );
    }

    const incident = await Incident.create({
      reportedBy: req.user?._id || req.user?.id,
      category,
      description: description ? String(description).trim().slice(0, 1000) : "",
      location: {
        type: "Point",
        coordinates: [lng, lat], // GeoJSON order [longitude, latitude]
      },
      occurredAt: occurredAt ? new Date(occurredAt) : new Date(),
      verificationStatus: "verified", // Auto-verify in development/testing
      status: "active",
    });

    // Dynamic Route Reassessment: scan and update any active journeys affected
    reassessActiveJourneys(incident).catch((err) =>
      console.error("[Incident] Error in dynamic reassessment trigger:", err.message)
    );

    res.status(201).json({
      success: true,
      message: "Safety incident reported and recorded successfully.",
      incident,
    });
  } catch (error) {
    next(error);
  }
}

async function getIncidents(req, res, next) {
  try {
    const { category, status = "active", limit = 50 } = req.query;
    const filter = {};

    if (category) filter.category = category;
    if (status) filter.status = status;

    const incidents = await Incident.find(filter)
      .sort({ createdAt: -1 })
      .limit(Number(limit) || 50)
      .populate("reportedBy", "displayName email role")
      .lean();

    res.status(200).json({
      success: true,
      count: incidents.length,
      incidents,
    });
  } catch (error) {
    next(error);
  }
}

async function getNearbyIncidents(req, res, next) {
  try {
    const lat = Number(req.query.latitude || req.query.lat);
    const lng = Number(req.query.longitude || req.query.lng);
    const radiusMeters = Number(req.query.radius || 3000);

    if (!validCoordinate(lat, lng)) {
      throw new ApiError(400, "Valid latitude and longitude are required for nearby query.");
    }

    const incidents = await Incident.find({
      status: "active",
      location: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [lng, lat],
          },
          $maxDistance: radiusMeters,
        },
      },
    })
      .limit(100)
      .lean();

    res.status(200).json({
      success: true,
      count: incidents.length,
      incidents,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  createIncident,
  getIncidents,
  getNearbyIncidents,
};
