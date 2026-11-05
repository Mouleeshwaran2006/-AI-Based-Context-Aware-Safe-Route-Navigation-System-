const express = require("express");
const {
  getRoutes,
  searchDestination,
} = require("../controllers/route.controller");
const { optionalAuth } = require("../middleware/auth.middleware");

const router = express.Router();

router.get("/geocode", optionalAuth, searchDestination);
router.post("/", optionalAuth, getRoutes);

module.exports = router;
