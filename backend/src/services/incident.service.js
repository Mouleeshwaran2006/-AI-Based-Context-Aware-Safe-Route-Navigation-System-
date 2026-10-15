const Incident = require("../models/Incident");

/**
 * Returns nearby verified incidents using the 2dsphere index.
 * Coordinates must be supplied as { longitude, latitude }.
 */
async function getRecentIncidents({
  longitude,
  latitude,
  radiusMeters = 2000,
}) {
  return Incident.find({
    status: "active",
    verificationStatus: "verified",
    location: {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [longitude, latitude],
        },
        $maxDistance: radiusMeters,
      },
    },
  })
    .limit(100)
    .lean();
}

module.exports = { getRecentIncidents };
