const express = require("express");
const { optionalAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { routingLimiter, geocodeLimiter } = require("../middleware/rateLimit.middleware");
const { routesRequest, geocodeQuery } = require("../validation/schemas");
const { geocode, getRoutes } = require("../controllers/route.controller");

const router = express.Router();

// Browsing routes does not need an account, but a token that IS sent must be valid.
router.get("/geocode", geocodeLimiter, optionalAuth, validate(geocodeQuery, "query"), geocode);
router.post("/", routingLimiter, optionalAuth, validate(routesRequest), getRoutes);

module.exports = router;
