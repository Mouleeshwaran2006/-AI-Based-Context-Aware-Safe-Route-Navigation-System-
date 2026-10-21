const express = require("express");
const {
  getRoutes,
  searchDestination,
} = require("../controllers/route.controller");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

// All route-provider requests require authentication.
router.get("/geocode", requireAuth, searchDestination);
router.post("/", requireAuth, getRoutes);

module.exports = router;
