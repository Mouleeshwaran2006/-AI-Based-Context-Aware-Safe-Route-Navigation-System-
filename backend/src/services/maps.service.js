const environment = require("../config/environment");

/**
 * Placeholder for the Google Maps Routes API integration.
 * Will return real route alternatives once configured.
 */
async function getRouteAlternatives(source, destination) {
  if (!environment.googleMapsApiKey) {
    throw new Error("Google Maps API key is not configured.");
  }

  /*
   * TODO: Implement Google Maps Routes API call.
   * Steps:
   *   1. POST to https://routes.googleapis.com/directions/v2:computeRoutes
   *   2. Request route alternatives (computeAlternativeRoutes: true)
   *   3. Parse polyline geometry and travel info
   *   4. Return normalised route objects: { id, distanceMeters, durationSeconds, polyline }
   */
  throw new Error("Route-provider integration is not implemented yet.");
}

module.exports = { getRouteAlternatives };
