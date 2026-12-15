const express = require("express");
const { requireAuth, optionalAuth } = require("../middleware/auth.middleware");
const { requireDatabase } = require("../middleware/database.middleware");
const { validate } = require("../middleware/validate.middleware");
const { feedbackCreate, listQuery } = require("../validation/schemas");
const c = require("../controllers/reportController");

const router = express.Router();
router.post("/", requireAuth, validate(feedbackCreate), c.submitRoadFeedback);
router.get("/", requireDatabase, optionalAuth, validate(listQuery, "query"), c.getHistoricalFeedback);
router.get("/stats", requireDatabase, optionalAuth, c.getFeedbackStats);

module.exports = router;
