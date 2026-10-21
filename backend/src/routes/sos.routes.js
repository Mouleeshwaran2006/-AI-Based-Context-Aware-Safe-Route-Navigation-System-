const express = require("express");
const {
  triggerSOS,
  getSOSHistory,
  resolveSOS,
} = require("../controllers/sosController");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

router.use(requireAuth);

router.post("/", triggerSOS);
router.get("/", getSOSHistory);
router.patch("/:id/resolve", resolveSOS);

module.exports = router;
