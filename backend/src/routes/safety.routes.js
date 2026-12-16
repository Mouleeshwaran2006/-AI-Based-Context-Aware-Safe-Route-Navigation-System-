const express = require("express");
const { optionalAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { routingLimiter } = require("../middleware/rateLimit.middleware");
const { heatmapQuery } = require("../validation/schemas");
const { getHeatmap } = require("../controllers/safety.controller");

const router = express.Router();

// Risk grid for drawing a safety heatmap (plan section 6). Model assessments, not guarantees.
router.get("/heatmap", routingLimiter, optionalAuth, validate(heatmapQuery, "query"), getHeatmap);

module.exports = router;
