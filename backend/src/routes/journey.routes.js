const express = require("express");

const router = express.Router();

// GET /api/journeys — placeholder; real ops must require auth and verify ownership
router.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Journey endpoint is available.",
    journeys: [],
  });
});

module.exports = router;
