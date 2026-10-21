const mongoose = require("mongoose");

const crowdReportSchema = new mongoose.Schema(
  {
    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    location: {
      type: {
        type: String,
        enum: ["Point"],
        required: true,
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true,
      },
    },
    crowdDensity: {
      type: Number, // 0.0 (empty) to 1.0 (very crowded)
      min: 0,
      max: 1,
      default: 0.5,
    },
    lightingLevel: {
      type: Number, // 0.0 (dark) to 1.0 (bright)
      min: 0,
      max: 1,
      default: 0.7,
    },
    safetyImpression: {
      type: String,
      enum: ["safe", "caution", "unsafe"],
      default: "safe",
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

crowdReportSchema.index({ location: "2dsphere" });
crowdReportSchema.index({ createdAt: -1 });

module.exports = mongoose.model("CrowdReport", crowdReportSchema);
