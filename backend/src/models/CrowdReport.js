const mongoose = require("mongoose");

const crowdReportSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: false,
    },
    userEmail: {
      type: String,
      default: "guest@saferoute.local",
    },
    journeyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Journey",
      required: false,
    },
    roadName: {
      type: String,
      default: "Current Road",
      trim: true,
    },
    turnIndex: {
      type: Number,
      default: 0,
    },
    maneuver: {
      type: String,
      default: "turn",
    },
    safetyScore: {
      type: Number,
      min: 1,
      max: 5,
      default: 5,
    },
    safetyLevel: {
      type: String,
      enum: ["safe", "moderate", "unsafe"],
      default: "safe",
    },
    lighting: {
      type: String,
      enum: ["well_lit", "dim", "dark", "unknown"],
      default: "well_lit",
    },
    roadCondition: {
      type: String,
      enum: ["good", "moderate", "poor", "under_construction"],
      default: "good",
    },
    crowdLevel: {
      type: String,
      enum: ["crowded", "moderate", "isolated"],
      default: "moderate",
    },
    tags: [
      {
        type: String,
        trim: true,
      },
    ],
    comment: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    mediaUri: {
      type: String,
      trim: true,
    },
    photos: [
      {
        type: String,
        trim: true,
      },
    ],
    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    reportedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

crowdReportSchema.index({ location: "2dsphere" });
crowdReportSchema.index({ createdAt: -1 });
crowdReportSchema.index({ roadName: 1 });

module.exports = mongoose.model("CrowdReport", crowdReportSchema);

