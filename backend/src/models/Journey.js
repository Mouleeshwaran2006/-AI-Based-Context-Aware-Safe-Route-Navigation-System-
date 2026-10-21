const mongoose = require("mongoose");

const journeySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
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
    currentLocation: {
      latitude: { type: Number },
      longitude: { type: Number },
      updatedAt: { type: Date },
    },
    selectedRouteId: {
      type: String,
    },
    encodedPolyline: {
      type: String,
    },
    routeCoordinates: [
      {
        latitude: { type: Number },
        longitude: { type: Number },
      },
    ],
    safetyScore: {
      type: Number,
    },
    riskLevel: {
      type: String,
      default: "UNKNOWN",
    },
    status: {
      type: String,
      enum: ["planned", "active", "completed", "cancelled"],
      default: "planned",
      index: true,
    },
    rerouteRecommended: {
      type: Boolean,
      default: false,
    },
    rerouteReason: {
      type: String,
    },
    lastReassessedAt: {
      type: Date,
    },
    startedAt: { type: Date },
    endedAt: { type: Date },
  },
  { timestamps: true }
);

journeySchema.index({ status: 1, updatedAt: -1 });

module.exports = mongoose.model("Journey", journeySchema);
