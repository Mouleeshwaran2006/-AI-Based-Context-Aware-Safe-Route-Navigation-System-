/**
 * Integration tests against a REAL MongoDB. They run only when TEST_MONGODB_URI is set, e.g.
 *   TEST_MONGODB_URI=mongodb://127.0.0.1:27017/saferoute_test npm test
 * (the database is wiped at the start of the run - use a throwaway database).
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { line, osrmRoute, start, json } = require("./helpers/mockServers");
const { encodePolyline } = require("../src/utils/polyline");

const URI = process.env.TEST_MONGODB_URI;
const A = { latitude: 13.0, longitude: 80.0 };
const B = { latitude: 13.0, longitude: 80.03 };

test("MongoDB-backed API + sockets", { skip: !URI && "set TEST_MONGODB_URI to run" }, async (t) => {
  const osrm = await start({
    handler: (req, res) => json(res, 200, { code: "Ok", routes: [osrmRoute(line({ latitude: 13.001, longitude: 80.01 }, B, 20))] }),
  });
  let aiRisk = 20;
  const ai = await start({
    handler: (req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/assess-route") {
          const body = JSON.parse(raw);
          const routes = body.routes.map((r) => {
            const isCurrent = r.id === "current";
            const risk = isCurrent ? aiRisk : 15;
            return { id: r.id, name: r.name, distanceMeters: r.distanceMeters, durationSeconds: r.durationSeconds, riskScore: risk, safetyScore: 100 - risk, riskLevel: "MODERATE", warnings: [], hotspots: [], segments: [], utility: -risk };
          });
          const best = routes.reduce((a, b2) => (a.riskScore <= b2.riskScore ? a : b2));
          return json(res, 200, { success: true, hour: body.hour, modelType: "test", dataProvenance: { kind: "seed" }, recommendedRouteId: best.id, aiExplanation: "ok", routes, seen: { crowd: body.crowdReports.length, verified: body.verifiedIncidents.length } });
        }
        if (req.url.startsWith("/incidents")) return json(res, 200, { records: [], provenance: { name: "test", verified: false } });
        return json(res, 404, {});
      });
    },
  });

  Object.assign(process.env, {
    NODE_ENV: "test", OSRM_BASE_URL: osrm.url, AI_SERVICE_URL: ai.url, ALLOW_INSECURE_DEV_AUTH: "true", MONGODB_URI: URI,
  });
  const mongoose = require("mongoose");
  await mongoose.connect(URI);
  await mongoose.connection.dropDatabase();
  const models = ["User", "Journey", "CrowdReport", "Incident", "SOSRecord", "EmergencyContact"].map((n) => require(`../src/models/${n}`));
  await Promise.all(models.map((m) => m.init()));
  const { User, Incident, SOSRecord, CrowdReport } = { User: models[0], Incident: models[3], SOSRecord: models[4], CrowdReport: models[2] };

  const app = require("../src/app");
  const { Server } = require("socket.io");
  const { registerSocketHandlers } = require("../src/sockets/socketServer");
  const httpServer = http.createServer(app);
  const io = new Server(httpServer);
  registerSocketHandlers(io);
  await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${httpServer.address().port}`;

  t.after(async () => {
    io.close();
    await new Promise((r) => httpServer.close(r));
    await mongoose.disconnect();
    await osrm.close();
    await ai.close();
  });

  const call = async (path, { method = "GET", body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const alice = "dev:alice@example.com";
  const bob = "dev:bob@example.com";
  const admin = "dev:admin@example.com";

  await t.test("first request creates the user; concurrent first requests do not duplicate it", async () => {
    const results = await Promise.all([1, 2, 3, 4].map(() => call("/api/auth/me", { token: alice })));
    assert.ok(results.every((r) => r.status === 200));
    assert.equal(await User.countDocuments({ email: "alice@example.com" }), 1);
    const sync = await call("/api/auth/sync", { method: "POST", token: alice, body: { name: "Alice", phone: "+91 98765 43210" } });
    assert.equal(sync.body.user.displayName, "Alice");
    assert.equal((await User.findOne({ email: "alice@example.com" })).phoneKey, "9876543210");
    assert.equal((await call("/api/auth/sync", { method: "POST", token: alice, body: { phone: "abc" } })).status, 400);
  });

  let journeyId;
  await t.test("journeys are private to their owner", async () => {
    await call("/api/auth/me", { token: bob });
    const created = await call("/api/journeys", {
      method: "POST", token: alice,
      body: { source: A, destination: B, selectedRouteId: "route-1", routeName: "Route A", safetyScore: null, riskLevel: "UNKNOWN", encodedPolyline: encodePolyline(line(A, B, 30)), steps: [] },
    });
    assert.equal(created.status, 201);
    journeyId = created.body.journey._id;
    assert.equal(created.body.journey.safetyScore, null);
    assert.equal((await call(`/api/journeys/${journeyId}`, { token: alice })).status, 200);
    assert.equal((await call(`/api/journeys/${journeyId}`, { token: bob })).status, 404);
    assert.equal((await call(`/api/journeys/${journeyId}`, { method: "PATCH", token: bob, body: { status: "cancelled" } })).status, 404);
    assert.equal((await call("/api/journeys/history", { token: bob })).body.count, 0);
    assert.equal((await call("/api/journeys/not-an-id", { token: alice })).status, 400);
    assert.equal((await call("/api/journeys", { method: "POST", token: alice, body: { source: A } })).status, 400);
  });

  await t.test("journey lifecycle: complete once, then it is closed", async () => {
    const done = await call(`/api/journeys/${journeyId}`, { method: "PATCH", token: alice, body: { status: "completed" } });
    assert.equal(done.body.journey.status, "completed");
    assert.ok(done.body.journey.endedAt);
    assert.equal((await call(`/api/journeys/${journeyId}`, { method: "PATCH", token: alice, body: { status: "active" } })).status, 409);
  });

  await t.test("emergency contacts: validated and scoped to the owner", async () => {
    assert.equal((await call("/api/emergency-contacts", { method: "POST", token: alice, body: { name: "Mom" } })).status, 400);
    const c = await call("/api/emergency-contacts", { method: "POST", token: alice, body: { name: "Mom", phone: "+91 91234 56789", relationship: "Parent" } });
    assert.equal(c.status, 201);
    const id = c.body.contact._id;
    assert.equal((await call(`/api/emergency-contacts/${id}`, { method: "DELETE", token: bob })).status, 404);
    assert.equal((await call("/api/emergency-contacts", { token: bob })).body.count, 0);
    assert.equal((await call("/api/emergency-contacts", { token: alice })).body.count, 1);
  });

  await t.test("SOS: saved, returns contacts + SMS text, repeated presses do not pile up", async () => {
    const first = await call("/api/sos", { method: "POST", token: alice, body: { location: { latitude: 13.01, longitude: 80.02, accuracyMeters: 12 } } });
    assert.equal(first.status, 201);
    assert.equal(first.body.contacts.length, 1);
    assert.match(first.body.smsBody, /EMERGENCY/);
    assert.match(first.body.shareUrl, /openstreetmap\.org/);
    assert.equal(first.body.sos.notified[0].status, "pending_device_sms");
    const second = await call("/api/sos", { method: "POST", token: alice, body: { location: { latitude: 13.02, longitude: 80.02 } } });
    assert.equal(second.body.alreadyActive, true);
    assert.equal(await SOSRecord.countDocuments({ user: (await User.findOne({ email: "alice@example.com" }))._id }), 1);
    const sosId = first.body.sos._id;
    assert.equal((await call(`/api/sos/${sosId}`, { token: bob })).status, 404);
    assert.equal((await call(`/api/sos/${sosId}`, { method: "PATCH", token: bob, body: { status: "resolved" } })).status, 404);
    const resolved = await call(`/api/sos/${sosId}`, { method: "PATCH", token: alice, body: { status: "resolved" } });
    assert.equal(resolved.body.sos.status, "resolved");
    assert.equal((await call("/api/sos", { method: "POST", token: alice, body: { location: { latitude: 200, longitude: 0 } } })).status, 400);
  });

  await t.test("incident workflow: pending is hidden and unused; verified counts; roles enforced; duplicates blocked", async () => {
    const report = { category: "harassment", description: "Catcalling near the bus stop", location: { latitude: 13.0, longitude: 80.012 } };
    const made = await call("/api/incidents", { method: "POST", token: alice, body: report });
    assert.equal(made.status, 201);
    assert.equal(made.body.incident.verificationStatus, "pending");
    assert.equal((await call("/api/incidents", { method: "POST", token: alice, body: report })).status, 409, "duplicate within 50 m / 1 h");
    assert.equal((await call("/api/incidents", { method: "POST", token: alice, body: { ...report, category: "volcano" } })).status, 400);

    const publicList = await call("/api/incidents/historical?limit=50");
    assert.equal(publicList.body.incidents.filter((i) => i.category === "harassment").length, 0, "pending reports are not public");
    assert.equal((await call("/api/incidents/mine", { token: alice })).body.count, 1);
    assert.equal((await call("/api/incidents/mine", { token: bob })).body.count, 0);

    // the AI must not see pending incidents
    const ctx = await require("../src/services/context.service").loadNearbyContext([A, B]);
    assert.equal(ctx.verifiedIncidents.length, 0);

    // regular users cannot review; admins can
    const id = made.body.incident._id;
    assert.equal((await call(`/api/incidents/${id}/review`, { method: "PATCH", token: alice, body: { verificationStatus: "verified" } })).status, 403);
    assert.equal((await call("/api/incidents/review/queue", { token: alice })).status, 403);
    await call("/api/auth/me", { token: admin });
    await User.updateOne({ email: "admin@example.com" }, { role: "admin" });
    const queue = await call("/api/incidents/review/queue?status=pending", { token: admin });
    assert.equal(queue.body.count, 1);
    const ok = await call(`/api/incidents/${id}/review`, { method: "PATCH", token: admin, body: { verificationStatus: "verified" } });
    assert.equal(ok.body.incident.verificationStatus, "verified");
    assert.ok(ok.body.incident.reviewedAt);

    const nowPublic = await call("/api/incidents/historical?limit=50");
    assert.equal(nowPublic.body.incidents.filter((i) => i.category === "harassment").length, 1);
    const nearby = await call("/api/incidents?lat=13.0&lng=80.012&radius=2000");
    assert.equal(nearby.body.incidents.length, 1, "$near query works");
    const ctx2 = await require("../src/services/context.service").loadNearbyContext([A, B]);
    assert.equal(ctx2.verifiedIncidents.length, 1, "verified incident now reaches the AI");
    assert.equal(ctx2.verifiedIncidents[0].category, "harassment");
  });

  await t.test("feedback: saved without exposing who wrote it; low ratings reach the AI, high ratings do not", async () => {
    const mk = (score, lng) => ({ roadName: "Mount Road", turnIndex: 1, maneuver: "turn-left", safetyScore: score, lighting: "dark", location: { latitude: 13.0, longitude: lng } });
    const low = await call("/api/reports", { method: "POST", token: alice, body: mk(1, 80.01) });
    assert.equal(low.status, 201);
    assert.equal(low.body.feedback.userId, undefined);
    assert.equal(low.body.feedback.safetyLevel, "unsafe");
    await call("/api/reports", { method: "POST", token: alice, body: mk(5, 80.015) });
    assert.equal((await call("/api/reports", { method: "POST", token: alice, body: { ...mk(9, 80.01) } })).status, 400);
    assert.equal((await call("/api/reports", { method: "POST", token: alice, body: { ...mk(3, 80.01), journeyId: journeyId } })).status, 201);
    assert.equal((await call("/api/reports", { method: "POST", token: bob, body: { ...mk(3, 80.01), journeyId: journeyId } })).status, 404, "cannot attach to someone else's journey");

    const list = await call("/api/reports?limit=10");
    assert.equal(list.body.reports.length, 3);
    assert.ok(list.body.reports.every((r) => r.userId === undefined && r.userEmail === undefined));
    const stats = await call("/api/reports/stats");
    assert.equal(stats.body.total, 3);

    const ctx = await require("../src/services/context.service").loadNearbyContext([A, B]);
    assert.equal(ctx.crowdReports.length, 2, "ratings <= 3 are used (1 and 3), the 5-star is not");
    assert.ok(ctx.crowdReports.every((r) => r.safetyScore <= 3));
  });

  await t.test("planning a route passes community data to the AI", async () => {
    const r = await call("/api/routes", { method: "POST", body: { source: A, destination: B } });
    assert.equal(r.status, 200);
    assert.equal(r.body.communityDataUsed.verifiedIncidents, 1);
    assert.equal(r.body.communityDataUsed.crowdReports, 2);
  });

  // ------------------------------------------------------------------ sockets
  const { io: ioClient } = require("socket.io-client");
  const connect = (token) =>
    new Promise((resolve, reject) => {
      const s = ioClient(base, { auth: { token }, transports: ["websocket"], reconnection: false });
      s.once("connect", () => resolve(s));
      s.once("connect_error", (e) => { s.close(); reject(e); });
    });
  const waitFor = (s, event, ms = 4000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
      s.once(event, (p) => { clearTimeout(timer); resolve(p); });
    });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  await t.test("sockets reject anonymous and forged connections", async () => {
    await assert.rejects(connect(undefined), /unauthorized/);
    await assert.rejects(connect("garbage"), /unauthorized/);
  });

  await t.test("live journey: join is ownership-checked; deviation triggers alternatives; arrival completes the journey", async () => {
    const road = line(A, B, 30);
    const created = await call("/api/journeys", {
      method: "POST", token: alice,
      body: { source: A, destination: B, selectedRouteId: "route-1", routeName: "Route A", encodedPolyline: encodePolyline(road), steps: [] },
    });
    const id = created.body.journey._id;

    const mallory = await connect(bob);
    const denied = await new Promise((r) => mallory.emit("journey:join", { journeyId: id }, r));
    assert.equal(denied.ok, false, "another user cannot join my journey");
    mallory.close();

    const sock = await connect(alice);
    const ack = await new Promise((r) => sock.emit("journey:join", { journeyId: id }, r));
    assert.equal(ack.ok, true);
    assert.equal(ack.monitoring, true);

    // location updates for a journey the socket never joined are ignored
    sock.emit("location:update", { journeyId: "a".repeat(24), latitude: 13, longitude: 80 });
    await sleep(900); // the server rate-limits each socket to one fix per 800 ms

    // three consecutive fixes ~330 m off the road
    const deviation = waitFor(sock, "route:deviation");
    const alternatives = waitFor(sock, "route:alternatives");
    for (let i = 0; i < 3; i += 1) {
      sock.emit("location:update", { journeyId: id, latitude: 13.003, longitude: 80.005 + i * 0.0005, accuracy: 8 });
      await sleep(900);
    }
    const dev = await deviation;
    assert.ok(dev.offRouteMeters > 200);
    const alt = await alternatives;
    assert.equal(alt.reason, "deviation");
    assert.ok(alt.routes[0].encodedPolyline);
    assert.equal(alt.routes[0].coordinates, undefined);

    // arrive
    const arrived = waitFor(sock, "journey:arrived");
    sock.emit("location:update", { journeyId: id, latitude: B.latitude, longitude: B.longitude - 0.0001, accuracy: 5 });
    await arrived;
    await sleep(200);
    const journey = await require("../src/models/Journey").findById(id);
    assert.equal(journey.status, "completed");
    sock.close();
  });

  await t.test("a new low-rated report near an active journey triggers an immediate safer-route offer", async () => {
    aiRisk = 20;
    const road = line(A, B, 30);
    const created = await call("/api/journeys", {
      method: "POST", token: alice,
      body: { source: A, destination: B, selectedRouteId: "route-1", routeName: "Route A", encodedPolyline: encodePolyline(road), steps: [] },
    });
    const id = created.body.journey._id;
    const sock = await connect(alice);
    await new Promise((r) => sock.emit("journey:join", { journeyId: id }, r));

    // The first fix triggers the baseline assessment of the stretch ahead
    const baseline = waitFor(sock, "route:risk_update");
    sock.emit("location:update", { journeyId: id, latitude: 13.0, longitude: 80.002, accuracy: 5 });
    assert.equal((await baseline).riskScore, 20);

    // Someone reports an unsafe stretch ahead; the AI now rates the road ahead worse
    aiRisk = 45;
    const offered = waitFor(sock, "route:alternatives");
    const report = await call("/api/reports", {
      method: "POST", token: bob,
      body: { roadName: "Mount Road", safetyScore: 1, lighting: "dark", location: { latitude: 13.0, longitude: 80.012 } },
    });
    assert.equal(report.status, 201);
    await sleep(900);
    sock.emit("location:update", { journeyId: id, latitude: 13.0, longitude: 80.004, accuracy: 5 });
    const alt = await offered;
    assert.equal(alt.reason, "new_report");
    assert.equal(alt.currentRiskScore, 45);
    assert.ok(alt.routes.length >= 1);
    sock.close();
  });

  await t.test("anonymous safety broadcasts carry no personal data", async () => {
    const sock = await connect(alice);
    const update = waitFor(sock, "safety:update");
    await call("/api/reports", {
      method: "POST", token: bob,
      body: { roadName: "Anna Salai", safetyScore: 2, lighting: "dim", location: { latitude: 13.05, longitude: 80.2 } },
    });
    const payload = await update;
    assert.deepEqual(Object.keys(payload).sort(), ["location", "roadName", "safetyLevel", "safetyScore"]);
    sock.close();
  });
});
