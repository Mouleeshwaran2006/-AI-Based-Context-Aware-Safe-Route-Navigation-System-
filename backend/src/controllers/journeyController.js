const Journey = require("../models/Journey");
const ApiError = require("../utils/ApiError");
const asyncHandler = require("../utils/asyncHandler");

const publicFields = "-__v";

const createJourney = asyncHandler(async (req, res) => {
  const journey = await Journey.create({ ...req.body, user: req.user._id, status: "active" });
  res.status(201).json({ success: true, journey });
});

const getJourneyHistory = asyncHandler(async (req, res) => {
  const journeys = await Journey.find({ user: req.user._id })
    .select("-steps -encodedPolyline")
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  res.json({ success: true, count: journeys.length, journeys });
});

const getJourney = asyncHandler(async (req, res) => {
  const journey = await Journey.findOne({ _id: req.params.id, user: req.user._id }).select(publicFields);
  if (!journey) throw new ApiError(404, "Journey not found.");
  res.json({ success: true, journey });
});

const updateJourney = asyncHandler(async (req, res) => {
  const journey = await Journey.findOne({ _id: req.params.id, user: req.user._id });
  if (!journey) throw new ApiError(404, "Journey not found.");
  if (["completed", "cancelled"].includes(journey.status)) {
    throw new ApiError(409, `This journey is already ${journey.status}.`);
  }
  const { status, ...rest } = req.body;
  if (rest.encodedPolyline || rest.selectedRouteId) journey.reroutes += 1;
  Object.assign(journey, rest);
  if (status) {
    journey.status = status;
    if (status !== "active") journey.endedAt = new Date();
  }
  await journey.save();
  res.json({ success: true, journey });
});

module.exports = { createJourney, getJourneyHistory, getJourney, updateJourney };
