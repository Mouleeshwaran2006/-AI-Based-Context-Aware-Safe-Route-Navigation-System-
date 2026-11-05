const express = require("express");
const {
  submitRoadFeedback,
  getHistoricalFeedback,
  getFeedbackStats,
} = require("../controllers/reportController");

const router = express.Router();

router.post("/", submitRoadFeedback);
router.get("/", getHistoricalFeedback);
router.get("/stats", getFeedbackStats);

module.exports = router;

