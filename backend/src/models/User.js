const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    firebaseUid: { type: String, required: true, unique: true, index: true },
    displayName: { type: String, trim: true, maxlength: 100 },
    email: { type: String, trim: true, lowercase: true },
    phoneNumber: { type: String, trim: true },
    // Last 10 digits of the phone number, used to match emergency contacts who also use the app
    phoneKey: { type: String, index: true, sparse: true },
    role: { type: String, enum: ["user", "responder", "admin"], default: "user" },
    // Push token registered by the mobile app: an Expo push token ("ExponentPushToken[...]") or an FCM token
    pushToken: { type: String, select: false },
  },
  { timestamps: true },
);

function toPhoneKey(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : undefined;
}

userSchema.pre("save", function () {
  if (this.isModified("phoneNumber")) this.phoneKey = toPhoneKey(this.phoneNumber);
});
userSchema.pre("findOneAndUpdate", function () {
  const set = this.getUpdate()?.$set;
  if (set && "phoneNumber" in set) set.phoneKey = toPhoneKey(set.phoneNumber);
});

userSchema.virtual("name").get(function () {
  return this.displayName;
});
userSchema.virtual("phone").get(function () {
  return this.phoneNumber;
});

userSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    ret.id = ret._id;
    delete ret.__v;
    delete ret.pushToken;
    return ret;
  },
});

const User = mongoose.model("User", userSchema);
User.toPhoneKey = toPhoneKey;
module.exports = User;
