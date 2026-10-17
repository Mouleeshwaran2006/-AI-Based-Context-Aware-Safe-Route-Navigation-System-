require("dotenv").config();

const environment = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI,
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID,
  firebaseClientEmail: process.env.FIREBASE_CLIENT_EMAIL,
  firebasePrivateKey: process.env.FIREBASE_PRIVATE_KEY,
  frontendOrigin: process.env.FRONTEND_ORIGIN || "http://localhost:8081",
  aiServiceUrl: process.env.AI_SERVICE_URL || "http://127.0.0.1:8000",
  googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY,
};

module.exports = environment;