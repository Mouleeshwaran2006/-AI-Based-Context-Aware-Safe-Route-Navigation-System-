const Journey = require("../models/Journey");
const Incident = require("../models/Incident");

let ioInstance = null;

function setSocketIO(io) {
  ioInstance = io;
}

function getSocketIO() {
  return ioInstance;
}

/**
 * Calculates Euclidean / approximate distance in meters between two lat/lng coordinates.
 */
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3; // metres
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

/**
 * Triggered whenever a new incident is submitted.
 * Scans active journeys, identifies affected ones, and dispatches real-time re-evaluations.
 */
async function reassessActiveJourneys(incident) {
  try {
    const incLon = incident.location?.coordinates?.[0];
    const incLat = incident.location?.coordinates?.[1];

    if (!incLon || !incLat) return;

    // Find all active journeys
    const activeJourneys = await Journey.find({ status: "active" });

    for (const journey of activeJourneys) {
      // Determine user's best known position (currentLocation or origin)
      const userLat = journey.currentLocation?.latitude || journey.source?.latitude;
      const userLon = journey.currentLocation?.longitude || journey.source?.longitude;

      if (!userLat || !userLon) continue;

      const dist = calculateDistanceMeters(userLat, userLon, incLat, incLon);

      // If incident is within 3 km of active traveler
      if (dist <= 3000) {
        journey.rerouteRecommended = true;
        journey.rerouteReason = `New ${incident.category.replace(/_/g, " ")} reported within ${(dist / 1000).toFixed(1)} km`;
        journey.lastReassessedAt = new Date();
        await journey.save();

        const io = getSocketIO();
        if (io) {
          const payload = {
            event: "route:update",
            journeyId: journey._id.toString(),
            reason: journey.rerouteReason,
            incident: {
              category: incident.category,
              description: incident.description,
              latitude: incLat,
              longitude: incLon,
              distanceMeters: Math.round(dist),
            },
            rerouteRecommended: true,
            timestamp: new Date().toISOString(),
          };

          io.to(`journey:${journey._id}`).emit("route:update", payload);
          io.to(`user:${journey.user}`).emit("route:update", payload);
          console.log(`[Dynamic Reassessment] Dispatched route:update for journey ${journey._id}`);
        }
      }
    }
  } catch (error) {
    console.error("[Dynamic Reassessment] Error evaluating active journeys:", error.message);
  }
}

module.exports = {
  setSocketIO,
  getSocketIO,
  reassessActiveJourneys,
  calculateDistanceMeters,
};
