/** Loads recent community data near a set of routes so the AI can use it (plan sections 8-9). */
const mongoose = require("mongoose");
const CrowdReport = require("../models/CrowdReport");
const Incident = require("../models/Incident");
const { boundingBox } = require("../utils/geo");

const REPORT_WINDOW_DAYS = 120;
const INCIDENT_WINDOW_DAYS = 365;

function box(lng1, lat1, lng2, lat2) {
  return { $geoWithin: { $box: [[lng1, lat1], [lng2, lat2]] } };
}

async function loadNearbyContext(points) {
  if (mongoose.connection.readyState !== 1 || !points.length) {
    return { crowdReports: [], verifiedIncidents: [] };
  }
  const bb = boundingBox(points, 500);
  const location = box(bb.minLng, bb.minLat, bb.maxLng, bb.maxLat);
  try {
    const [reports, incidents] = await Promise.all([
      CrowdReport.find({
        location,
        safetyScore: { $lte: 3 },
        reportedAt: { $gte: new Date(Date.now() - REPORT_WINDOW_DAYS * 86400000) },
      })
        .select("location safetyScore reportedAt roadName")
        .limit(300)
        .lean(),
      // Only reviewer-VERIFIED incidents influence scores
      Incident.find({
        location,
        verificationStatus: "verified",
        status: "active",
        createdAt: { $gte: new Date(Date.now() - INCIDENT_WINDOW_DAYS * 86400000) },
      })
        .select("location category occurredAt createdAt")
        .limit(300)
        .lean(),
    ]);
    return {
      crowdReports: reports.map((r) => ({
        latitude: r.location.coordinates[1],
        longitude: r.location.coordinates[0],
        safetyScore: r.safetyScore,
        reportedAt: r.reportedAt?.toISOString(),
        verified: false,
        roadName: r.roadName,
      })),
      verifiedIncidents: incidents.map((i) => ({
        latitude: i.location.coordinates[1],
        longitude: i.location.coordinates[0],
        category: i.category,
        occurredAt: (i.occurredAt || i.createdAt)?.toISOString(),
      })),
    };
  } catch {
    return { crowdReports: [], verifiedIncidents: [] };
  }
}

module.exports = { loadNearbyContext };
