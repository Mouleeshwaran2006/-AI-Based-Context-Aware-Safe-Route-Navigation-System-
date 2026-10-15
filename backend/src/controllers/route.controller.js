/**
 * Validates source/destination coordinates and returns a 501 until
 * the Google Maps and AI integrations are implemented.
 */
async function getRoutes(req, res, next) {
  try {
    const { source, destination, mode } = req.body;

    if (!source || !destination) {
      return res.status(400).json({
        success: false,
        message: "Source and destination are required.",
      });
    }

    const validCoordinate = (point) =>
      point &&
      Number.isFinite(point.latitude) &&
      Number.isFinite(point.longitude) &&
      point.latitude >= -90 &&
      point.latitude <= 90 &&
      point.longitude >= -180 &&
      point.longitude <= 180;

    if (!validCoordinate(source) || !validCoordinate(destination)) {
      return res.status(400).json({
        success: false,
        message: "Invalid source or destination coordinates.",
      });
    }

    // Intentional 501 — do not fabricate routes or safety scores
    return res.status(501).json({
      success: false,
      message: "Route-provider and AI integrations are not configured yet.",
      requestedMode: mode === "safest" ? "safest" : "all",
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getRoutes };
