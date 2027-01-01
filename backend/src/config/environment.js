require("dotenv").config();

const csv = (value, fallback = []) =>
  (value ? value.split(",") : fallback).map((item) => item.trim()).filter(Boolean);

const nodeEnv = process.env.NODE_ENV || "development";

const environment = {
  nodeEnv,
  isProduction: nodeEnv === "production",
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI,

  // Firebase Admin (verifies ID tokens, sends push notifications). Free Spark plan is enough.
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
  firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL,
  firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY,

  // Browser origins allowed by CORS. Native mobile apps send no Origin header and are always allowed.
  corsOrigins: csv(process.env.FRONTEND_ORIGIN, ["http://localhost:8081", "http://localhost:19006"]),

  // Push notifications via Expo's free push service (no Firebase messaging setup needed)
  expoPushUrl: process.env.EXPO_PUSH_URL || "https://exp.host/--/api/v2/push/send",
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || "",

  // Python AI service
  aiServiceUrl: (process.env.AI_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, ""),
  aiServiceApiKey: process.env.AI_SERVICE_API_KEY || "",
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS) || 10000,

  // Free map services (no API key, no billing)
  osrmBaseUrl: (process.env.OSRM_BASE_URL || "https://router.project-osrm.org").replace(/\/+$/, ""),
  // The public demo server (router.project-osrm.org) ONLY routes cars and silently answers
  // walking requests with car routes. Walking therefore uses OSM's FOSSGIS foot server.
  osrmFootBaseUrl: (process.env.OSRM_FOOT_BASE_URL || "https://routing.openstreetmap.de/routed-foot").replace(/\/+$/, ""),
  // OSRM ignores the profile segment of the URL (the server decides); "driving" is the accepted value.
  osrmProfile: process.env.OSRM_PROFILE || "driving",
  nominatimBaseUrl: (process.env.NOMINATIM_BASE_URL || "https://nominatim.openstreetmap.org").replace(/\/+$/, ""),
  // Nominatim's usage policy requires an identifying User-Agent. Put your own contact here.
  geocoderUserAgent:
    process.env.GEOCODER_USER_AGENT || "SafeRouteStudentProject/1.0 (set GEOCODER_USER_AGENT in .env)",
  geocoderContactEmail: process.env.GEOCODER_CONTACT_EMAIL || "",
  geocoderCountryCodes: process.env.GEOCODER_COUNTRY_CODES || "in",
  geocoderMinIntervalMs: Number(process.env.GEOCODER_MIN_INTERVAL_MS) || 1100,
  mapsTimeoutMs: Number(process.env.MAPS_TIMEOUT_MS) || 12000,
  maxJourneyDistanceKm: Number(process.env.MAX_JOURNEY_DISTANCE_KM) || 500,
  maxWalkDistanceKm: Number(process.env.MAX_WALK_DISTANCE_KM) || 25,

  // Local testing only (ignored in production): accept "Bearer dev:<email>" instead of a Firebase token
  allowInsecureDevAuth:
    process.env.ALLOW_INSECURE_DEV_AUTH === "true" && nodeEnv !== "production",
};

module.exports = environment;
