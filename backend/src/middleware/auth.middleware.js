const mongoose = require("mongoose");
const environment = require("../config/environment");
const ApiError = require("../utils/ApiError");
const User = require("../models/User");

function bearerToken(headerValue) {
  if (typeof headerValue !== "string") return null;
  const [scheme, token] = headerValue.split(" ");
  return scheme === "Bearer" && token ? token.trim() : null;
}

/**
 * Verify a bearer token and return { uid, email, name } or throw ApiError.
 * There is NO guest mode: a missing/invalid token is never converted into a shared account.
 */
async function verifyIdToken(token) {
  if (environment.allowInsecureDevAuth && token.startsWith("dev:")) {
    // Local testing only (never enabled in production): "Bearer dev:alice@example.com"
    const email = token.slice(4).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new ApiError(401, "Invalid development token.");
    return { uid: `dev-${email}`, email, name: email.split("@")[0] };
  }

  let auth;
  try {
    auth = require("../config/firebase").getFirebaseAuth();
  } catch {
    throw new ApiError(503, "Authentication is not configured on the server (Firebase Admin credentials missing).");
  }
  let decoded;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch {
    throw new ApiError(401, "Your session has expired or is invalid. Please sign in again.");
  }

  if (decoded.email && decoded.email_verified !== true) {
    throw new ApiError(403, "Please verify your email address before using SafeRoute.");
  }

  return { uid: decoded.uid, email: decoded.email, name: decoded.name };
}

/** Verifies the token when one is sent; anonymous requests continue without req.user. */
async function optionalAuth(req, _res, next) {
  try {
    const token = bearerToken(req.headers.authorization);
    if (token) req.firebaseUser = await verifyIdToken(token);
    next();
  } catch (error) {
    next(error);
  }
}

async function requireAuth(req, _res, next) {
  try {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw new ApiError(401, "Please sign in to use this feature.");
    if (mongoose.connection.readyState !== 1) throw new ApiError(503, "The database is unavailable right now. Please try again shortly.");

    req.firebaseUser = await verifyIdToken(token);
    // Atomic upsert: safe when several requests from a new user arrive at the same time.
    req.user = await User.findOneAndUpdate(
      { firebaseUid: req.firebaseUser.uid },
      {
        $setOnInsert: {
          firebaseUid: req.firebaseUser.uid,
          role: "user",
          email: req.firebaseUser.email || undefined,
          displayName: req.firebaseUser.name || undefined,
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    next();
  } catch (error) {
    next(error);
  }
}

function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new ApiError(403, "You do not have permission to do that."));
    }
    return next();
  };
}

module.exports = { requireAuth, optionalAuth, requireRole, verifyIdToken, bearerToken };
