const Incident = require("../models/Incident");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const service = require("../services/incident.service");
const monitor = require("../services/journeyMonitor");

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== undefined ? Number(value) : fallback);

const getNearby = asyncHandler(async (req, res) => {
  const result = await service.getNearbyIncidents({
    latitude: num(req.query.lat, 13.0827),
    longitude: num(req.query.lng, 80.2707),
    radiusMeters: Math.min(num(req.query.radius, 5000), 50000),
  });
  res.json({ success: true, count: result.incidents.length, incidents: result.incidents, dataProvenance: result.provenance });
});

const getHistorical = asyncHandler(async (req, res) => {
  const result = await service.getHistoricalIncidents({ category: req.valid.query.category, limit: req.valid.query.limit });
  res.json({ success: true, count: result.incidents.length, incidents: result.incidents, dataProvenance: result.provenance });
});

const getStats = asyncHandler(async (_req, res) => {
  res.json({ success: true, stats: await service.getIncidentStats() });
});

const create = asyncHandler(async (req, res) => {
  const incident = await service.createIncident(req.user._id, req.body);
  res.status(201).json({
    success: true,
    message: "Thank you. Your report was received and will be reviewed before it affects any safety score.",
    incident: { _id: incident._id, category: incident.category, verificationStatus: incident.verificationStatus, createdAt: incident.createdAt },
  });
});

const mine = asyncHandler(async (req, res) => {
  const incidents = await Incident.find({ reportedBy: req.user._id }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ success: true, count: incidents.length, incidents });
});

const reviewQueue = asyncHandler(async (req, res) => {
  const status = req.valid.query.status || "pending";
  const incidents = await Incident.find({ verificationStatus: status }).sort({ createdAt: 1 }).limit(req.valid.query.limit).lean();
  res.json({ success: true, count: incidents.length, incidents });
});

const review = asyncHandler(async (req, res) => {
  const incident = await Incident.findByIdAndUpdate(
    req.params.id,
    { verificationStatus: req.body.verificationStatus, reviewedBy: req.user._id, reviewedAt: new Date() },
    { returnDocument: "after" },
  );
  if (!incident) throw new ApiError(404, "Incident not found.");
  if (incident.verificationStatus === "verified") {
    const [longitude, latitude] = incident.location.coordinates;
    monitor.markDirtyNear({ latitude, longitude }); // active journeys nearby re-evaluate their route
  }
  res.json({ success: true, incident });
});

module.exports = { getNearby, getHistorical, getStats, create, mine, reviewQueue, review };
