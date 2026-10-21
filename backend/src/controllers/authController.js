const User = require("../models/User");
const ApiError = require("../utils/ApiError");

async function getProfile(req, res, next) {
  try {
    if (!req.user) {
      throw new ApiError(401, "Not authenticated.");
    }
    res.status(200).json({
      success: true,
      user: req.user,
    });
  } catch (error) {
    next(error);
  }
}

async function syncProfile(req, res, next) {
  try {
    const { name, displayName, phone, phoneNumber } = req.body || {};
    const finalName = name || displayName;
    const finalPhone = phone || phoneNumber;

    const user = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          ...(finalName ? { displayName: finalName } : {}),
          ...(finalPhone ? { phoneNumber: finalPhone } : {}),
        },
      },
      { new: true }
    );

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getProfile,
  syncProfile,
};
