const mongoose = require("mongoose");

const sosRecordSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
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
    address: {
      type: String,
      trim: true,
      maxlength: 255,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "EMERGENCY: SafeRoute SOS Alert Triggered!",
    },
    journey: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Journey",
    },
    status: {
      type: String,
      enum: ["dispatched", "acknowledged", "resolved", "cancelled"],
      default: "dispatched",
      index: true,
    },
    contactsNotified: [
      {
        name: String,
        phone: String,
        status: {
          type: String,
          enum: ["sent", "failed", "pending"],
          default: "sent",
        },
        timestamp: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    resolvedAt: {
      type: Date,
    },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

sosRecordSchema.index({ location: "2dsphere" });
sosRecordSchema.index({ createdAt: -1 });

module.exports = mongoose.model("SOSRecord", sosRecordSchema);
