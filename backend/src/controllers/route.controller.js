const ApiError = require("../utils/ApiError");
const {
  geocodeAddress,
  getRouteAlternatives,
} = require("../services/maps.service");
const { assessRoutesWithContext } = require("../services/safety.service");

const validCoordinate = (point) =>
  point &&
  Number.isFinite(point.latitude) &&
  Number.isFinite(point.longitude) &&
  point.latitude >= -90 &&
  point.latitude <= 90 &&
  point.longitude >= -180 &&
  point.longitude <= 180;

async function searchDestination(req, res, next) {
  try {
    const address =
      typeof req.query.address === "string" ? req.query.address.trim() : "";

    if (!address || address.length > 200) {
      throw new ApiError(400, "Enter a destination (up to 200 characters).");
    }

    const result = await geocodeAddress(address);
    res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    next(error);
  }
}

async function getRoutes(req, res, next) {
  try {
    const { source, destination, timeOfDay } = req.body || {};

    if (!validCoordinate(source) || !validCoordinate(destination)) {
      throw new ApiError(400, "Valid source and destination coordinates are required.");
    }

    // 1. Fetch route alternatives from Google Routes API
    const rawRoutes = await getRouteAlternatives(source, destination);

    // 2. Perform Context-Aware AI Risk Assessment & Ranking
    const assessedRoutes = await assessRoutesWithContext(rawRoutes, {
      origin: source,
      destination,
      timeOfDay,
    });

    const recommended = assessedRoutes.find((r) => r.isRecommended) || assessedRoutes[0];

    res.status(200).json({
      success: true,
      count: assessedRoutes.length,
      routes: assessedRoutes,
      recommendedRouteId: recommended ? recommended.id : null,
      evaluatedAt: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRoutes, searchDestination };
