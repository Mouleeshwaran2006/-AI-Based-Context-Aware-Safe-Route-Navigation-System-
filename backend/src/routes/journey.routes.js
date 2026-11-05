const express = require("express");
const {
  createJourney,
  getJourneyHistory,
  getJourneyById,
  updateJourney,
} = require("../controllers/journeyController");
const { submitRoadFeedback } = require("../controllers/reportController");

const router = express.Router();

router.post("/", createJourney);
router.get("/history", getJourneyHistory);
router.get("/", getJourneyHistory);
router.get("/:id", getJourneyById);
router.patch("/:id", updateJourney);
router.post("/:id/feedback", (req, _res, next) => {
  req.body.journeyId = req.params.id;
  next();
}, submitRoadFeedback);

module.exports = router;
