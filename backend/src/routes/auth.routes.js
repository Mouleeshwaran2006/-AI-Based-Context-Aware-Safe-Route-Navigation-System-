const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const { validate } = require("../middleware/validate.middleware");
const { authSync, deviceToken } = require("../validation/schemas");
const User = require("../models/User");
const asyncHandler = require("../utils/asyncHandler");

const router = express.Router();

const publicUser = (u) => ({
  id: u._id,
  firebaseUid: u.firebaseUid,
  displayName: u.displayName,
  name: u.displayName,
  email: u.email,
  phoneNumber: u.phoneNumber,
  phone: u.phoneNumber,
  role: u.role,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

router.get("/me", requireAuth, (req, res) => res.json({ success: true, user: publicUser(req.user) }));

// Creates/updates the profile from the VERIFIED token (uid and email are never taken from the body)
router.post(
  "/sync",
  requireAuth,
  validate(authSync),
  asyncHandler(async (req, res) => {
    const { name, displayName, phone, phoneNumber } = req.body;
    const set = {};
    if (req.firebaseUser.email) set.email = req.firebaseUser.email;
    const finalName = name || displayName || req.firebaseUser.name;
    if (finalName) set.displayName = finalName;
    const finalPhone = phone || phoneNumber;
    if (finalPhone) set.phoneNumber = finalPhone;

    const user = await User.findOneAndUpdate(
      { firebaseUid: req.firebaseUser.uid },
      { $set: set },
      { returnDocument: "after", runValidators: true },
    );
    res.json({ success: true, message: "User profile synchronized successfully.", user: publicUser(user) });
  }),
);

// The app registers its FCM device token here so contacts who also use the app can be pushed on SOS
router.put(
  "/device-token",
  requireAuth,
  validate(deviceToken),
  asyncHandler(async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { $set: { pushToken: req.body.token } });
    res.json({ success: true });
  }),
);

module.exports = router;
