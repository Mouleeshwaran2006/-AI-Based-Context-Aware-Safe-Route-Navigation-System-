/**
 * Checks that everything the backend needs is configured and reachable, and says what to fix.
 *   npm run check-env
 * Exit code is 1 if any check FAILS (warnings do not fail).
 */
const environment = require("../src/config/environment");

const results = [];
const record = (status, name, detail, fix) => results.push({ status, name, detail, fix });
const pass = (name, detail) => record("PASS", name, detail);
const warn = (name, detail, fix) => record("WARN", name, detail, fix);
const fail = (name, detail, fix) => record("FAIL", name, detail, fix);

const A = { latitude: 13.0827, longitude: 80.2707 }; // Chennai Central
const B = { latitude: 13.0405, longitude: 80.2337 }; // T. Nagar

async function checkNode() {
  const major = Number(process.versions.node.split(".")[0]);
  if (major >= 18) pass("Node.js", `v${process.versions.node}`);
  else fail("Node.js", `v${process.versions.node} is too old`, "Install Node.js 20 or newer.");
}

async function checkMongo() {
  if (!environment.mongoUri) {
    return fail("MongoDB", "MONGODB_URI is not set", "Create a free Atlas cluster and paste its connection string into backend/.env (see docs/SETUP_GUIDE.md, step 2).");
  }
  const mongoose = require("mongoose");
  try {
    const connection = await mongoose.createConnection(environment.mongoUri, { serverSelectionTimeoutMS: 7000 }).asPromise();
    await connection.db.admin().ping();
    pass("MongoDB", `connected to database "${connection.name}"`);
    await connection.close();
  } catch (error) {
    fail(
      "MongoDB",
      error.message.split("\n")[0],
      /auth/i.test(error.message)
        ? "Wrong database username/password. Re-check the user you created in Atlas (special characters in the password must be URL-encoded)."
        : "In Atlas open Network Access and allow your IP address (or 0.0.0.0/0 while developing). Check the connection string too.",
    );
  }
}

async function checkFirebase() {
  const { firebaseProjectId: id, firebaseClientEmail: email, firebasePrivateKey: key } = environment;
  const missing = [["FIREBASE_PROJECT_ID", id], ["FIREBASE_CLIENT_EMAIL", email], ["FIREBASE_PRIVATE_KEY", key]].filter(([, v]) => !v).map(([n]) => n);
  if (missing.length) {
    return fail("Firebase Admin", `missing ${missing.join(", ")}`, "Firebase console -> Project settings -> Service accounts -> Generate new private key, then copy the three values into backend/.env (docs/SETUP_GUIDE.md, step 1).");
  }
  try {
    const { getFirebaseAdmin } = require("../src/config/firebase");
    const admin = getFirebaseAdmin();
    admin.auth(); // throws if the credential cannot be parsed
    if (!/@.*\.iam\.gserviceaccount\.com$/.test(email)) {
      warn("Firebase Admin", "FIREBASE_CLIENT_EMAIL does not look like a service-account address", "It should end with .iam.gserviceaccount.com");
    } else {
      pass("Firebase Admin", `credential for project "${id}" parsed (token checks happen on first login)`);
    }
  } catch (error) {
    fail("Firebase Admin", error.message.split("\n")[0], 'Put FIREBASE_PRIVATE_KEY in double quotes on ONE line, keeping the "\\n" sequences exactly as in the downloaded JSON.');
  }
}

async function checkAi() {
  const headers = environment.aiServiceApiKey ? { "X-Internal-Key": environment.aiServiceApiKey } : {};
  try {
    const health = await fetch(`${environment.aiServiceUrl}/health`, { signal: AbortSignal.timeout(6000) });
    if (!health.ok) throw new Error(`/health returned HTTP ${health.status}`);
    const info = await (await fetch(`${environment.aiServiceUrl}/model-info`, { signal: AbortSignal.timeout(6000) })).json();
    const probe = await fetch(`${environment.aiServiceUrl}/assess-route`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ routes: [{ id: "t", name: "T", durationSeconds: 60, coordinates: [A, B] }], hour: 22 }),
      signal: AbortSignal.timeout(10000),
    });
    if (probe.status === 401) {
      return fail("AI service", "reachable but rejected the API key", "AI_SERVICE_API_KEY must be the same value in backend/.env and ai-service/.env.");
    }
    if (!probe.ok) throw new Error(`/assess-route returned HTTP ${probe.status}`);
    const kind = info.dataProvenance?.kind;
    pass("AI service", `${info.modelType}, data: ${info.dataProvenance?.name}, ${info.facilities ?? 0} police/hospital points`);
    if (kind === "seed") {
      warn("AI data", "using the illustrative SAMPLE dataset", "Safety scores are not based on real incidents yet. See docs/DATA_SOURCES.md.");
    }
  } catch (error) {
    fail("AI service", `${environment.aiServiceUrl}: ${error.message}`, "Start it: cd ai-service && python -m uvicorn app.main:app --port 8000 (and check AI_SERVICE_URL).");
  }
}

async function checkRouting() {
  const { getRouteAlternatives } = require("../src/services/maps.service");
  for (const [mode, label] of [["DRIVE", "OSRM (driving)"], ["WALK", "OSRM foot server (walking)"]]) {
    try {
      const started = Date.now();
      const routes = await getRouteAlternatives(A, B, mode);
      pass(label, `${routes.length} route(s) in ${Date.now() - started} ms`);
    } catch (error) {
      fail(label, error.message, "The public routing servers may be busy or blocked on this network. Retry later, or self-host OSRM and set OSRM_BASE_URL / OSRM_FOOT_BASE_URL.");
    }
  }
}

async function checkGeocoder() {
  if (/set GEOCODER_USER_AGENT/.test(environment.geocoderUserAgent)) {
    warn("Nominatim policy", "GEOCODER_USER_AGENT is still the placeholder", 'Set it to something identifying you, e.g. "SafeRoute/1.0 (you@example.com)". Nominatim may block anonymous traffic.');
  }
  try {
    const { geocodeAddress } = require("../src/services/maps.service");
    const hit = await geocodeAddress("Chennai Central railway station");
    pass("Nominatim (address search)", hit.formattedAddress.slice(0, 70));
  } catch (error) {
    fail("Nominatim (address search)", error.message, "Check your internet connection and that GEOCODER_USER_AGENT is set.");
  }
}

async function checkMisc() {
  if (environment.allowInsecureDevAuth) {
    if (environment.isProduction) fail("Dev auth", "ALLOW_INSECURE_DEV_AUTH with NODE_ENV=production", "Remove ALLOW_INSECURE_DEV_AUTH.");
    else warn("Dev auth", "ALLOW_INSECURE_DEV_AUTH is on (accepts fake 'dev:' tokens)", "Fine for local curl tests; keep it off otherwise.");
  }
  if (environment.isProduction && environment.corsOrigins.some((o) => o.includes("localhost"))) {
    warn("CORS", "FRONTEND_ORIGIN still lists localhost in production", "Set FRONTEND_ORIGIN to your real web app address (native apps need nothing).");
  }
}

async function runChecks() {
  results.length = 0;
  await checkNode();
  await checkMongo();
  await checkFirebase();
  await checkAi();
  await checkRouting();
  await checkGeocoder();
  await checkMisc();
  return results.slice();
}

function print(list) {
  const icon = { PASS: "✅", WARN: "⚠️ ", FAIL: "❌" };
  for (const r of list) {
    console.log(`${icon[r.status]} ${r.name.padEnd(28)} ${r.detail}`);
    if (r.fix) console.log(`     -> ${r.fix}`);
  }
  const fails = list.filter((r) => r.status === "FAIL").length;
  const warns = list.filter((r) => r.status === "WARN").length;
  console.log(`\n${fails ? "❌" : "✅"} ${list.length - fails - warns} passed, ${warns} warning(s), ${fails} failed`);
  return fails;
}

if (require.main === module) {
  runChecks()
    .then((list) => process.exit(print(list) ? 1 : 0))
    .catch((error) => {
      console.error("check-env crashed:", error);
      process.exit(1);
    });
}

module.exports = { runChecks, print };
