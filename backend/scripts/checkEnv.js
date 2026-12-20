const fs = require("fs");
const path = require("path");
require("dotenv").config();

const envPath = path.resolve(__dirname, "..", ".env");
const aiEnvPath = path.resolve(__dirname, "..", "..", "ai-service", ".env");

function status(ok, label, detail = "") {
  console.log(`${ok ? "[OK]  " : "[MISS]"} ${label}${detail ? ` - ${detail}` : ""}`);
  return ok;
}

async function checkMongo() {
  if (!process.env.MONGODB_URI) return false;
  if (!/^mongodb(?:\+srv)?:\/\//.test(process.env.MONGODB_URI)) return false;
  try {
    const mongoose = require("mongoose");
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
    await mongoose.disconnect();
    return true;
  } catch (_) {
    return false;
  }
}

async function main() {
  let failures = 0;
  console.log("SafeRoute environment check");

  if (!fs.existsSync(envPath)) {
    status(false, "backend/.env");
  } else {
    status(true, "backend/.env", "found");
  }

  const mongo = await checkMongo();
  failures += status(mongo, "MongoDB", mongo ? "connected" : "MONGODB_URI missing, invalid, or unreachable") ? 0 : 1;

  const firebaseFields = ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"];
  const firebasePresent = firebaseFields.every((key) => Boolean(process.env[key]));
  failures += status(firebasePresent, "Firebase Admin config", firebasePresent ? "all fields present" : "one or more fields missing") ? 0 : 1;

  if (process.env.FIREBASE_PRIVATE_KEY) {
    const key = process.env.FIREBASE_PRIVATE_KEY.trim();
    const parsed = key.startsWith('"') && key.endsWith('"') ? key.slice(1, -1).replace(/\\n/g, "\n") : key.replace(/\\n/g, "\n");
    const validKey = parsed.includes("BEGIN PRIVATE KEY") && parsed.includes("END PRIVATE KEY");
    failures += status(validKey, "Firebase private key format", validKey ? "valid PEM markers" : "expected one-line key with \\\\n sequences") ? 0 : 1;
  }

  const ua = (process.env.GEOCODER_USER_AGENT || "").trim();
  const hasPlaceholder = !ua || ua.includes("your-name") || ua.includes("your-email");
  failures += status(!hasPlaceholder, "GEOCODER_USER_AGENT", hasPlaceholder ? "set a real name/contact value" : "configured") ? 0 : 1;

  const aiUrl = (process.env.AI_SERVICE_URL || "").trim();
  if (!aiUrl) {
    failures += status(false, "AI_SERVICE_URL") ? 0 : 1;
  } else {
    try {
      const response = await fetch(`${aiUrl.replace(/\/$/, "")}/health`);
      failures += status(response.ok, "AI service", response.ok ? "reachable" : `HTTP ${response.status}`) ? 0 : 1;
    } catch (_) {
      failures += status(false, "AI service", "not reachable") ? 0 : 1;
    }
  }

  const aiKey = (process.env.AI_SERVICE_API_KEY || "").trim();
  const aiEnvKey = fs.existsSync(aiEnvPath)
    ? require("dotenv").parse(fs.readFileSync(aiEnvPath)).AI_SERVICE_API_KEY || ""
    : "";
  if (aiKey || aiEnvKey) {
    const matches = aiKey && aiEnvKey && aiKey === aiEnvKey;
    failures += status(matches, "AI service shared secret", matches ? "matches" : "configure the same key in backend/.env and ai-service/.env") ? 0 : 1;
  } else {
    status(true, "AI service shared secret", "optional and currently unset");
  }

  const mobileEnvPath = path.resolve(__dirname, "..", "..", "mobile", ".env");
  if (fs.existsSync(mobileEnvPath)) {
    const mobile = require("dotenv").parse(fs.readFileSync(mobileEnvPath));
    const firebaseKeys = ["EXPO_PUBLIC_FIREBASE_API_KEY", "EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN", "EXPO_PUBLIC_FIREBASE_PROJECT_ID", "EXPO_PUBLIC_FIREBASE_APP_ID"];
    const ready = firebaseKeys.every((key) => Boolean(mobile[key]));
    failures += status(ready, "Mobile Firebase config", ready ? "all fields present" : "one or more fields missing") ? 0 : 1;
  } else {
    failures += status(false, "mobile/.env", "create it from mobile/.env.example") ? 0 : 1;
  }

  if (failures) {
    console.log(`\n${failures} check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("\nAll required checks passed.");
  }
}

main();
