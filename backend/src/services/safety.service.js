const { getRecentIncidents } = require("./incident.service");

/**
 * Collects available safety context for a given location.
 * This is an initial implementation — not a complete risk model.
 */
async function getSafetyContext(latitude, longitude) {
  const incidents = await getRecentIncidents({
    latitude,
    longitude,
    radiusMeters: 2000,
  });

  return {
    incidents,
    incidentCount: incidents.length,
    dataSource: "verified_incident_reports",
  };
}

module.exports = { getSafetyContext };
