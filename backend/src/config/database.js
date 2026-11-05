const mongoose = require("mongoose");
const environment = require("./environment");

async function connectDatabase() {
  if (!environment.mongoUri) {
    console.warn("MONGODB_URI is missing from backend .env; running with in-memory fallback.");
    return;
  }

  try {
    await mongoose.connect(environment.mongoUri, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log("MongoDB Atlas connected successfully.");
  } catch (err) {
    console.warn("MongoDB Atlas connection notice:", err.message);
    console.warn("Backend will continue serving requests with in-memory persistence fallback.");
  }
}

module.exports = connectDatabase;
