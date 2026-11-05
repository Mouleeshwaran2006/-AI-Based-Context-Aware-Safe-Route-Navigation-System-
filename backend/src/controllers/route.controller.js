const ApiError = require("../utils/ApiError");
const {
  geocodeAddress,
  getRouteAlternatives,
} = require("../services/maps.service");
const { recommendSafestRoute } = require("../services/ai.service");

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
    const { source, destination, hour } = req.body || {};

    if (!validCoordinate(source) || !validCoordinate(destination)) {
      throw new ApiError(400, "Valid source and destination coordinates are required.");
    }

    const baseRoutes = await getRouteAlternatives(source, destination);

    // Run Tamil Nadu AI route recommendation engine
    const aiRecommendation = recommendSafestRoute(baseRoutes, hour);

    res.status(200).json({
      success: true,
      routes: aiRecommendation?.routes || baseRoutes,
      recommendedRouteId: aiRecommendation?.recommendedRouteId || baseRoutes[0]?.id,
      aiExplanation: aiRecommendation?.aiExplanation || "Assessed via Tamil Nadu road safety network.",
      stateJurisdiction: "Tamil Nadu State Highway & Urban Police Zones",
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRoutes, searchDestination };
