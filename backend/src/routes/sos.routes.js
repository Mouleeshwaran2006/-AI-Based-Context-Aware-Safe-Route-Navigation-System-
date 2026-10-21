const express = require("express");

const router = express.Router();

// POST /api/sos — explicit 501 until real delivery is configured
// WARNING: do not return 200 here — no alert is actually sent yet
router.post("/", (req, res) => {
  res.status(501).json({
    success: false,
    message:
      "SOS delivery is not configured. No emergency alert was sent.",
  });
});

module.exports = router;
