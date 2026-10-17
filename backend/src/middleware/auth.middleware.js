const { getFirebaseAdmin } = require("../config/firebase");
const User = require("../models/User");

/**
 * Verifies the Firebase Bearer token and attaches the Mongoose user to req.user.
 * Creates a user document on first login if one does not exist yet.
 */
async function requireAuth(req, res, next) {
  try {
    const authorization = req.headers.authorization || "";

    if (!authorization.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
    }

    const idToken = authorization.slice("Bearer ".length).trim();
    if (!idToken) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required.",
      });
    }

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
    next();
  } catch (error) {
    // Handle any Firebase authentication token verification errors
    if (
      error.code?.startsWith("auth/") ||
      error.name === "FirebaseAuthError" ||
      error.message?.includes("Decoding Firebase ID token failed")
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }
    next(error);
  }
}

module.exports = { requireAuth };
