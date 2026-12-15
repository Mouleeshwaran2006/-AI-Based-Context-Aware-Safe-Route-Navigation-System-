const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { journeyCreate, journeyUpdate, idParam } = require("../validation/schemas");
const c = require("../controllers/journeyController");

const router = express.Router();
router.use(requireAuth);

router.post("/", validate(journeyCreate), c.createJourney);
router.get("/history", c.getJourneyHistory);
router.get("/:id", validate(idParam, "params"), c.getJourney);
router.patch("/:id", validate(idParam, "params"), validate(journeyUpdate), c.updateJourney);

module.exports = router;
