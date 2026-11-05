const express = require("express");
const {
  getRecentIncidents,
  getHistoricalIncidents,
  createIncident,
  getIncidentStats,
} = require("../services/incident.service");
const { submitRoadFeedback } = require("../controllers/reportController");

const router = express.Router();

// GET /api/incidents — return recent incidents near coordinate or latest
router.get("/", async (req, res, next) => {
  try {
    const lat = req.query.lat ? Number(req.query.lat) : 13.0827;
    const lng = req.query.lng ? Number(req.query.lng) : 80.2707;
    const radius = req.query.radius ? Number(req.query.radius) : 5000;

    const incidents = await getRecentIncidents({
      latitude: lat,
      longitude: lng,
      radiusMeters: radius,
    });

    res.status(200).json({
      success: true,
      count: incidents.length,
      incidents,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/incidents/historical — historical safety incidents
router.get("/historical", async (req, res, next) => {
  try {
    const { category, status, startDate, endDate, limit } = req.query;
    const incidents = await getHistoricalIncidents({
      category,
      status,
      startDate,
      endDate,
      limit: limit ? Number(limit) : 50,
    });

    res.status(200).json({
      success: true,
      count: incidents.length,
      incidents,
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/incidents/stats — incident categories & safety stats
router.get("/stats", async (_req, res, next) => {
  try {
    const stats = await getIncidentStats();
    res.status(200).json({
      success: true,
      stats,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/incidents — report new incident
router.post("/", async (req, res, next) => {
  try {
    const { category, description, location, occurredAt } = req.body || {};
    if (!category || !location) {
      return res.status(400).json({
        success: false,
        message: "Category and location are required.",
      });
    }

    const incident = await createIncident({
      category,
      description,
      location,
      occurredAt: occurredAt ? new Date(occurredAt) : new Date(),
      reportedBy: req.user?._id || undefined,
    });

    res.status(201).json({
      success: true,
      message: "Incident reported successfully.",
      incident,
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/incidents/feedback — alias for road safety feedback
router.post("/feedback", submitRoadFeedback);

module.exports = router;
