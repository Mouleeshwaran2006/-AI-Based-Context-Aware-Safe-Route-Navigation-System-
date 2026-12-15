const mongoose = require("mongoose");

const notifiedContactSchema = new mongoose.Schema(
  {
    contactId: { type: mongoose.Schema.Types.ObjectId, ref: "EmergencyContact" },
    name: String,
    phone: String,
    // push  = delivered to a contact who also uses the app (FCM)
    // sms   = the phone app must send an SMS (we cannot send SMS for free from the server)
    channel: { type: String, enum: ["push", "sms"], default: "sms" },
    status: { type: String, enum: ["sent", "failed", "pending_device_sms"], default: "pending_device_sms" },
    error: String,
  },
  { _id: false },
);

const sosSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    journey: { type: mongoose.Schema.Types.ObjectId, ref: "Journey" },
    status: { type: String, enum: ["active", "cancelled", "resolved"], default: "active", index: true },
    location: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      accuracyMeters: Number,
      at: { type: Date, default: Date.now },
    },
    message: { type: String, maxlength: 300 },
    shareUrl: String,
    notified: [notifiedContactSchema],
    resolvedAt: Date,
  },
  { timestamps: true },
);

sosSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("SOSRecord", sosSchema);
