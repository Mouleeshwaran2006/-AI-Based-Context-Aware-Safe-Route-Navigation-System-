const { getFirebaseAdmin } = require("../config/firebase");
const User = require("../models/User");

/**
 * Verifies the Firebase Bearer token and attaches the Mongoose user to req.user.
 * Supports guest mode if token is omitted or is 'guest'.
 */
async function requireAuth(req, res, next) {
  try {
    const authorization = req.headers.authorization || "";

    if (!authorization.startsWith("Bearer ")) {
      // In development or guest mode, allow guest access
      req.user = {
        _id: "000000000000000000000000",
        displayName: "Guest Explorer",
        email: "guest@saferoute.local",
      };
      return next();
    }

    const idToken = authorization.slice("Bearer ".length).trim();
    if (!idToken || idToken === "guest" || idToken === "null" || idToken === "undefined") {
      req.user = {
        _id: "000000000000000000000000",
        displayName: "Guest Explorer",
        email: "guest@saferoute.local",
      };
      return next();
    }

    try {
      const admin = getFirebaseAdmin();
      const decodedToken = await admin.auth().verifyIdToken(idToken);

      let user = await User.findOne({ firebaseUid: decodedToken.uid });

      if (!user) {
        user = await User.create({
          firebaseUid: decodedToken.uid,
          email: decodedToken.email || undefined,
          displayName: decodedToken.name || undefined,
        });
      }

      req.user = user;
      req.firebaseUser = decodedToken;
      return next();
    } catch (firebaseErr) {
      // In development, if Firebase token cannot be validated online, fall back to guest user
      if (process.env.NODE_ENV !== "production") {
        req.user = {
          _id: "000000000000000000000000",
          displayName: "Dev User",
          email: "dev@saferoute.local",
        };
        return next();
      }

      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }
  } catch (error) {
    next(error);
  }
}

async function optionalAuth(req, _res, next) {
  return requireAuth(req, _res, next);
}

module.exports = { requireAuth, optionalAuth };
