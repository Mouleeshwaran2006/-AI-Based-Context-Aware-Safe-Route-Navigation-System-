const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");
const User = require("../models/User");

const router = express.Router();

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile.
 */
router.get("/me", requireAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.user._id,
      firebaseUid: req.user.firebaseUid,
      displayName: req.user.displayName,
      name: req.user.displayName,
      email: req.user.email,
      phoneNumber: req.user.phoneNumber,
      phone: req.user.phoneNumber,
      role: req.user.role,
      createdAt: req.user.createdAt,
      updatedAt: req.user.updatedAt,
    },
  });
});

/**
 * POST /api/auth/sync
 * Synchronizes Firebase authentication state with MongoDB.
 * Reads UID and email strictly from the verified Firebase token.
 * Updates or creates the user profile via an upsert.
 */
router.post("/sync", requireAuth, async (req, res, next) => {
  try {
    const { name, displayName, phone, phoneNumber } = req.body || {};
    const finalName = name || displayName || req.firebaseUser.name;
    const finalPhone = phone || phoneNumber;

    const updateFields = {
      email: req.firebaseUser.email || undefined,
    };

    if (finalName !== undefined) {
      updateFields.displayName = finalName;
    }
    if (finalPhone !== undefined) {
      updateFields.phoneNumber = finalPhone;
    }

    const user = await User.findOneAndUpdate(
      { firebaseUid: req.firebaseUser.uid },
      {
        $set: updateFields,
        $setOnInsert: {
          firebaseUid: req.firebaseUser.uid,
          role: "user",
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
        runValidators: true,
      }
    );

    res.status(200).json({
      success: true,
      message: "User profile synchronized successfully.",
      user: {
        id: user._id,
        firebaseUid: user.firebaseUid,
        displayName: user.displayName,
        name: user.displayName,
        email: user.email,
        phoneNumber: user.phoneNumber,
        phone: user.phoneNumber,
        role: user.role,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
