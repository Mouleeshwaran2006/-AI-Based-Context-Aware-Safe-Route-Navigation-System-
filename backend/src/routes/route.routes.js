const express = require("express");
const { getRoutes } = require("../controllers/route.controller");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

// POST /api/routes — requires auth; returns 501 until integrations are ready
router.post("/", requireAuth, getRoutes);

module.exports = router;
