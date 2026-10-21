const express = require("express");
const {
  createIncident,
  getIncidents,
  getNearbyIncidents,
} = require("../controllers/incidentController");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

// Public read endpoints
router.get("/", getIncidents);
router.get("/nearby", getNearbyIncidents);

// Authenticated write endpoint
router.post("/", requireAuth, createIncident);

module.exports = router;
