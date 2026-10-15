const express = require("express");
const { requireAuth } = require("../middleware/auth.middleware");

const router = express.Router();

// GET /api/auth/me — returns the authenticated user's profile
router.get("/me", requireAuth, (req, res) => {
  res.json({
    success: true,
    user: {
      id: req.user._id,
      firebaseUid: req.user.firebaseUid,
      displayName: req.user.displayName,
      email: req.user.email,
      role: req.user.role,
    },
  });
});

module.exports = router;
