const mongoose = require("mongoose");

const journeySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: false,
      index: true,
    },
    userEmail: {
      type: String,
      default: "guest@saferoute.local",
    },
    source: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      address: { type: String },
    },
    destination: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      address: { type: String },
    },
    selectedRouteId: {
      type: String,
    },
    routeName: {
      type: String,
    },
    safetyScore: {
      type: Number,
      default: 85,
    },
    riskLevel: {
      type: String,
      default: "LOWER",
    },
    distanceMeters: {
      type: Number,
    },
    durationSeconds: {
      type: Number,
    },
    steps: [
      {
        instruction: String,
        maneuver: String,
        roadName: String,
        distanceMeters: Number,
        durationSeconds: Number,
        startLocation: {
          latitude: Number,
          longitude: Number,
        },
        endLocation: {
          latitude: Number,
          longitude: Number,
        },
      },
    ],
    feedbacks: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "CrowdReport",
      },
    ],
    status: {
      type: String,
      enum: ["planned", "active", "completed", "cancelled"],
      default: "active",
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

journeySchema.index({ createdAt: -1 });

module.exports = mongoose.model("Journey", journeySchema);
