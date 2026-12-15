const CrowdReport = require("../models/CrowdReport");
const Journey = require("../models/Journey");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");
const { getIO } = require("../sockets/socketServer");
const monitor = require("../services/journeyMonitor");

// Never expose who reported what
const publicSelect = "-userId -userEmail -journeyId -__v";

const submitRoadFeedback = asyncHandler(async (req, res) => {
  const b = req.body;
  if (b.journeyId) {
    const owns = await Journey.exists({ _id: b.journeyId, user: req.user._id });
    if (!owns) throw new ApiError(404, "Journey not found.");
  }

  const feedback = await CrowdReport.create({
    userId: req.user._id,
    journeyId: b.journeyId,
    roadName: b.roadName,
    turnIndex: b.turnIndex,
    maneuver: b.maneuver,
    safetyScore: b.safetyScore,
    safetyLevel: b.safetyLevel || (b.safetyScore >= 4 ? "safe" : b.safetyScore === 3 ? "moderate" : "unsafe"),
    lighting: b.lighting,
    roadCondition: b.roadCondition,
    crowdLevel: b.crowdLevel,
    tags: b.tags,
    comment: b.comment,
    mediaUri: b.mediaUri,
    photos: b.photos,
    location: { type: "Point", coordinates: [b.location.longitude, b.location.latitude] },
  });
  if (b.journeyId) await Journey.updateOne({ _id: b.journeyId }, { $push: { feedbacks: feedback._id } });

  // Anonymous, minimal broadcast so other travellers' apps can refresh
  getIO()?.to("safety:public").emit("safety:update", {
    roadName: feedback.roadName,
    safetyScore: feedback.safetyScore,
    safetyLevel: feedback.safetyLevel,
    location: b.location,
  });
  if (feedback.safetyScore <= 3) monitor.markDirtyNear(b.location);

  res.status(201).json({ success: true, feedback: await CrowdReport.findById(feedback._id).select(publicSelect).lean() });
});

const getHistoricalFeedback = asyncHandler(async (req, res) => {
  const { limit, roadName } = req.valid.query;
  const query = roadName ? { roadName: new RegExp(roadName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") } : {};
  const reports = await CrowdReport.find(query).select(publicSelect).sort({ reportedAt: -1 }).limit(limit).lean();
  res.json({ success: true, count: reports.length, reports });
});

const getFeedbackStats = asyncHandler(async (_req, res) => {
  const [totals] = await CrowdReport.aggregate([
    { $group: { _id: null, total: { $sum: 1 }, averageSafetyScore: { $avg: "$safetyScore" } } },
  ]);
  const byLevel = await CrowdReport.aggregate([{ $group: { _id: "$safetyLevel", count: { $sum: 1 } } }]);
  res.json({
    success: true,
    total: totals?.total || 0,
    averageSafetyScore: totals ? Number(totals.averageSafetyScore.toFixed(2)) : null,
    byLevel: Object.fromEntries(byLevel.map((r) => [r._id, r.count])),
  });
});

module.exports = { submitRoadFeedback, getHistoricalFeedback, getFeedbackStats };
