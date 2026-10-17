const express = require("express");

const router = express.Router();

// GET /api/incidents — temporary public listing endpoint
// TODO: replace with database-backed retrieval and auth once models are seeded
router.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Incident listing endpoint is available.",
    incidents: [],
  });
});

module.exports = router;
