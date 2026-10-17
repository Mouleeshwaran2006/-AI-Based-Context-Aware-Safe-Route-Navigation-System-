const mongoose = require("mongoose");
const environment = require("./environment");

async function connectDatabase() {
  if (!environment.mongoUri) {
    throw new Error("MONGODB_URI is missing from the backend .env file.");
  }
  await mongoose.connect(environment.mongoUri);
  console.log("MongoDB Atlas connected successfully.");
}

module.exports = connectDatabase;
