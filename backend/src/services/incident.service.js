/**
 * Incidents shown to users come from two honest sources:
 *   1. reports submitted by users that a reviewer VERIFIED (MongoDB)
 *   2. the AI service's reference dataset (clearly labelled with its provenance)
 * Pending / rejected reports are never shown publicly and never affect safety scores.
 */
const Incident = require("../models/Incident");
const mongoose = require("mongoose");
const ApiError = require("../utils/ApiError");
const { fetchDatasetIncidents } = require("./ai.service");
const { haversineMeters } = require("../utils/geo");

const dbReady = () => mongoose.connection.readyState === 1;

function datasetToIncident(record, provenance) {
  return {
    _id: record.id,
    category: record.category,
    description: [record.incident_type, record.safety_notes].filter(Boolean).join(". "),
    location: { type: "Point", coordinates: [record.longitude, record.latitude] },
    occurredAt: record.occurred_date || null,
    // What this record IS, so the app never presents sample or media data as official statistics
    verificationStatus:
      provenance?.basis === "media_reports" ? "media_reported" : provenance?.basis === "sample" ? "sample_data" : "dataset",
    status: "active",
    source: provenance?.name || "dataset",
  };
}

async function datasetIncidents(filters = {}) {
  const { records, provenance } = await fetchDatasetIncidents(1000);
  let mapped = records.map((r) => datasetToIncident(r, provenance));
  if (filters.category) mapped = mapped.filter((i) => i.category === filters.category);
  return { incidents: mapped, provenance };
}

async function getHistoricalIncidents({ category, limit = 50 } = {}) {
  const query = { verificationStatus: "verified" };
  if (category) query.category = category;
  const fromDb = dbReady() ? await Incident.find(query).sort({ createdAt: -1 }).limit(limit).lean() : [];
  const { incidents: dataset, provenance } = await datasetIncidents({ category });
  return { incidents: [...fromDb, ...dataset].slice(0, limit), provenance };
}

async function getNearbyIncidents({ latitude, longitude, radiusMeters }) {
  const fromDb = dbReady()
    ? await Incident.find({
        verificationStatus: "verified",
        location: { $near: { $geometry: { type: "Point", coordinates: [longitude, latitude] }, $maxDistance: radiusMeters } },
      })
        .limit(100)
        .lean()
    : [];
  const { incidents: dataset, provenance } = await datasetIncidents();
  const near = dataset.filter(
    (i) => haversineMeters({ latitude, longitude }, { latitude: i.location.coordinates[1], longitude: i.location.coordinates[0] }) <= radiusMeters,
  );
  return { incidents: [...fromDb, ...near], provenance };
}

async function createIncident(userId, input) {
  const [lng, lat] = [input.location.longitude, input.location.latitude];

  // Duplicate / spam guard: same person, same category, within 50 m, within the last hour
  const duplicate = await Incident.findOne({
    reportedBy: userId,
    category: input.category,
    createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) },
    location: { $near: { $geometry: { type: "Point", coordinates: [lng, lat] }, $maxDistance: 50 } },
  }).lean();
  if (duplicate) {
    throw new ApiError(409, "You already reported this here recently. Thank you - our reviewers have it.");
  }

  return Incident.create({
    reportedBy: userId,
    category: input.category,
    description: input.description,
    occurredAt: input.occurredAt,
    photos: input.photos,
    location: { type: "Point", coordinates: [lng, lat] },
    verificationStatus: "pending",
  });
}

async function getIncidentStats() {
  const dbStats = dbReady()
    ? await Incident.aggregate([{ $match: { verificationStatus: "verified" } }, { $group: { _id: "$category", count: { $sum: 1 } } }])
    : [];
  const { incidents } = await datasetIncidents();
  const stats = {};
  for (const row of dbStats) stats[row._id] = (stats[row._id] || 0) + row.count;
  for (const row of incidents) stats[row.category] = (stats[row.category] || 0) + 1;
  return stats;
}

module.exports = { getHistoricalIncidents, getNearbyIncidents, createIncident, getIncidentStats };
