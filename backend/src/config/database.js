const mongoose = require("mongoose");
const environment = require("./environment");

async function connectDatabase() {
  if (!environment.mongoUri) {
    console.warn("MONGODB_URI is missing: routing and address search still work, but accounts, journeys, reports and SOS are unavailable (503).");
    return false;
  }
  try {
    await mongoose.connect(environment.mongoUri, { serverSelectionTimeoutMS: 5000 });
    console.log("MongoDB connected.");
    return true;
  } catch (err) {
    console.warn("MongoDB connection failed:", err.message);
    console.warn("Stateful endpoints will return 503 until the database is reachable. Data is never silently kept in memory.");
    return false;
  }
}

module.exports = connectDatabase;
