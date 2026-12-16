/**
 * Give an existing user the admin role so they can review incident reports.
 *   npm run make-admin -- you@example.com
 * The person must have signed in to the app at least once (that creates their user record).
 */
const mongoose = require("mongoose");
require("dotenv").config();

async function main() {
  const email = (process.argv[2] || "").trim().toLowerCase();
  if (!email) {
    console.error("Usage: npm run make-admin -- <email>");
    process.exit(1);
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set in backend/.env");
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  const result = await mongoose.connection
    .collection("users")
    .updateOne({ email }, { $set: { role: "admin" } });
  await mongoose.disconnect();

  if (result.matchedCount === 0) {
    console.error(`No user with email ${email}. Sign in to the app with that account once, then run this again.`);
    process.exit(2);
  }
  console.log(`${email} is now an admin.`);
}

main().catch((error) => {
  console.error("Failed:", error.message);
  process.exit(1);
});
