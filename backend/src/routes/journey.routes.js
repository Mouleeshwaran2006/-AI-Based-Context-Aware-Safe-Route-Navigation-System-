const express = require("express");
const {
  startJourney,
  getActiveJourney,
  updateJourneyLocation,
  reassessJourney,
  endJourney,
} = require("../controllers/journeyController");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

router.use(requireAuth);

router.post("/", startJourney);
router.get("/active", getActiveJourney);
router.patch("/:id/location", updateJourneyLocation);
router.post("/:id/reassess", reassessJourney);
router.post("/:id/end", endJourney);

module.exports = router;
