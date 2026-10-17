const mongoose = require("mongoose");

const emergencyContactSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    phoneNumber: {
      type: String,
      trim: true,
    },
    relationship: {
      type: String,
      trim: true,
      maxlength: 50,
      default: "Other",
    },
    enabled: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// Keep phone and phoneNumber in sync before validation (Mongoose 8/9 sync hook)
emergencyContactSchema.pre("validate", function () {
  if (this.phone && !this.phoneNumber) {
    this.phoneNumber = this.phone;
  } else if (this.phoneNumber && !this.phone) {
    this.phone = this.phoneNumber;
  }
});

emergencyContactSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    if (!ret.phone && ret.phoneNumber) {
      ret.phone = ret.phoneNumber;
    }
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model("EmergencyContact", emergencyContactSchema);
