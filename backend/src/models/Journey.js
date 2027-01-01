const mongoose = require("mongoose");

const point = { latitude: { type: Number, required: true }, longitude: { type: Number, required: true }, address: String };

const journeySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    source: point,
    destination: point,
    travelMode: { type: String, enum: ["DRIVE", "WALK"], default: "DRIVE" },
    selectedRouteId: String,
    routeName: String,
    // null when the AI service was unavailable: never invent a score
    safetyScore: { type: Number, min: 0, max: 100, default: null },
    riskLevel: { type: String, enum: ["LOWER", "MODERATE", "ELEVATED", "HIGH", "UNKNOWN"], default: "UNKNOWN" },
    distanceMeters: Number,
    durationSeconds: Number,
    // Route geometry (polyline5) used server-side for deviation detection and reassessment
    encodedPolyline: { type: String, maxlength: 400000 },
    steps: [
      {
        instruction: String,
        maneuver: String,
        roadName: String,
        distanceMeters: Number,
        durationSeconds: Number,
        startLocation: { latitude: Number, longitude: Number },
        endLocation: { latitude: Number, longitude: Number },
      },
    ],
    feedbacks: [{ type: mongoose.Schema.Types.ObjectId, ref: "CrowdReport" }],
    lastLocation: { latitude: Number, longitude: Number, at: Date },
    reroutes: { type: Number, default: 0 },
    status: { type: String, enum: ["planned", "active", "completed", "cancelled"], default: "active" },
    startedAt: { type: Date, default: Date.now },
    endedAt: Date,
  },
  { timestamps: true },
);

journeySchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Journey", journeySchema);
