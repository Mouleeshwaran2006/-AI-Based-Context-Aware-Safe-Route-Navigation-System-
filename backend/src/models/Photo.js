const mongoose = require("mongoose");

// Binary payloads are never loaded unless a query explicitly asks for them (select: false)
const binary = {
  data: { type: Buffer, required: true, select: false },
  contentType: { type: String, required: true, select: false },
};

/**
 * A user-submitted photo of a place. Stored in MongoDB (free Atlas tier, no card needed): the
 * server re-encodes every upload to a small JPEG and a thumbnail and strips ALL metadata, so no
 * EXIF GPS or device info is ever kept. Photos start `pending` and are only public once a
 * reviewer approves them.
 */
const photoSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], required: true }, // [lng, lat]
    },
    roadName: { type: String, trim: true, maxlength: 200 },
    caption: { type: String, trim: true, maxlength: 200 },
    status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    flags: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    width: Number,
    height: Number,
    bytes: Number,
    image: binary,
    thumb: binary,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
  },
  { timestamps: true },
);

photoSchema.index({ location: "2dsphere" });
photoSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model("Photo", photoSchema);
