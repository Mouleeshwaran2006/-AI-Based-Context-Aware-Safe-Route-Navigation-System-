const ApiError = require("../utils/ApiError");
const {
  geocodeAddress,
  getRouteAlternatives,
} = require("../services/maps.service");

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
    const { source, destination } = req.body || {};

    if (!validCoordinate(source) || !validCoordinate(destination)) {
      throw new ApiError(400, "Valid source and destination coordinates are required.");
    }

    const routes = await getRouteAlternatives(source, destination);
    res.status(200).json({
      success: true,
      routes,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRoutes, searchDestination };
