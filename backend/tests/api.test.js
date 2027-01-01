const test = require("node:test");
const assert = require("node:assert/strict");
const { line, osrmRoute, start, json } = require("./helpers/mockServers");

const A = { latitude: 13.0067, longitude: 80.2033 };
const B = { latitude: 13.0405, longitude: 80.2337 };

test("HTTP API", async (t) => {
  let aiMode = "ok";
  let lastAiBody = null;
  let lastGridQuery = null;

  const osrm = await start({
    handler: (req, res) => {
      const url = new URL(req.url, "http://x");
      if (url.pathname.startsWith("/route/v1/")) {
        return json(res, 200, { code: "Ok", routes: [osrmRoute(line(A, B)), osrmRoute(line(A, B, 20, 0.01))] });
      }
      if (url.pathname === "/search") {
        return json(res, 200, [{ lat: "13.0418", lon: "80.2341", display_name: "T. Nagar, Chennai" }]);
      }
      return json(res, 404, {});
    },
  });
  const ai = await start({
    handler: (req, res) => {
      if (aiMode === "down") return json(res, 500, { detail: "boom" });
      if (req.url.startsWith("/risk-grid")) {
        const q = new URL(req.url, "http://x").searchParams;
        lastGridQuery = Object.fromEntries(q);
        if (Number(q.get("step_m")) < 150) return json(res, 400, { detail: "Area too large" });
        return json(res, 200, { hour: 22, stepMeters: Number(q.get("step_m")), count: 1, cells: [{ latitude: 13.0, longitude: 80.0, riskScore: 70, riskLevel: "ELEVATED", hasData: true }] });
      }
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/assess-route") {
          lastAiBody = JSON.parse(raw);
          const routes = lastAiBody.routes.map((r, i) => ({
            id: r.id, name: r.name, distanceMeters: r.distanceMeters, durationSeconds: r.durationSeconds,
            riskScore: i === 0 ? 60 : 20, safetyScore: i === 0 ? 40 : 80, riskLevel: i === 0 ? "ELEVATED" : "LOWER",
            utility: i === 0 ? -62 : -20, warnings: [], hotspots: [], segments: [], dataCoverage: 0.9,
          }));
          return json(res, 200, {
            success: true, hour: lastAiBody.hour, modelType: "rule_based_v3",
            dataProvenance: { kind: "seed", verified: false }, recommendedRouteId: "route-2",
            recommendedRouteName: "Route B", aiExplanation: "Route B is safer.", routes: [routes[1], routes[0]],
          });
        }
        return json(res, 404, {});
      });
    },
  });
  t.after(async () => { await osrm.close(); await ai.close(); });

  Object.assign(process.env, {
    NODE_ENV: "test",
    OSRM_BASE_URL: osrm.url,
    OSRM_FOOT_BASE_URL: osrm.url,
    NOMINATIM_BASE_URL: osrm.url,
    AI_SERVICE_URL: ai.url,
    GEOCODER_MIN_INTERVAL_MS: "1",
    ALLOW_INSECURE_DEV_AUTH: "true",
  });
  delete process.env.MONGODB_URI;
  const app = require("../src/app");
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, { method = "GET", body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };

  await t.test("POST /api/routes returns AI-scored routes, recommended first, no raw coordinates", async () => {
    const r = await call("/api/routes", { method: "POST", body: { source: A, destination: B, hour: 22 } });
    assert.equal(r.status, 200);
    assert.equal(r.body.recommendedRouteId, "route-2");
    assert.equal(r.body.routes[0].id, "route-2");
    assert.equal(r.body.routes[0].safetyScore, 80);
    assert.ok(r.body.routes[0].encodedPolyline.length > 10);
    assert.equal(r.body.routes[0].coordinates, undefined);
    assert.equal(r.body.aiStatus.available, true);
    assert.equal(lastAiBody.hour, 22);
    assert.ok(lastAiBody.routes[0].coordinates.length > 10, "AI receives full geometry");
  });

  await t.test("travel mode is validated and reaches the AI service", async () => {
    const walk = await call("/api/routes", { method: "POST", body: { source: A, destination: B, travelMode: "WALK" } });
    assert.equal(walk.status, 200);
    assert.equal(walk.body.travelMode, "WALK");
    assert.equal(lastAiBody.travelMode, "WALK");
    await call("/api/routes", { method: "POST", body: { source: A, destination: B } });
    assert.equal(lastAiBody.travelMode, "DRIVE", "driving is the default");
    assert.equal((await call("/api/routes", { method: "POST", body: { source: A, destination: B, travelMode: "FLY" } })).status, 400);
  });

  await t.test("when the AI service is down routes still work but scores are null, never invented", async () => {
    aiMode = "down";
    const r = await call("/api/routes", { method: "POST", body: { source: A, destination: B } });
    assert.equal(r.status, 200);
    assert.equal(r.body.aiStatus.available, false);
    for (const route of r.body.routes) {
      assert.equal(route.safetyScore, null);
      assert.equal(route.riskLevel, "UNKNOWN");
    }
    assert.match(r.body.aiExplanation, /unavailable/i);
    aiMode = "ok";
  });

  await t.test("input validation", async () => {
    const bad1 = await call("/api/routes", { method: "POST", body: { source: { latitude: 200, longitude: 80 }, destination: B } });
    assert.equal(bad1.status, 400);
    const bad2 = await call("/api/routes", { method: "POST", body: { source: A } });
    assert.equal(bad2.status, 400);
    const bad3 = await call("/api/routes/geocode");
    assert.equal(bad3.status, 400);
    const ok = await call("/api/routes/geocode?address=T%20Nagar");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.coordinate.latitude, 13.0418);
  });

  await t.test("heatmap proxies the AI risk grid and validates the area", async () => {
    const ok = await call("/api/safety/heatmap?minLat=13&maxLat=13.05&minLng=80&maxLng=80.05&stepMeters=300&hour=22");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.cells[0].riskLevel, "ELEVATED");
    assert.equal(lastGridQuery.step_m, "300");
    assert.equal(lastGridQuery.hour, "22");
    assert.equal(lastGridQuery.travel_mode, "DRIVE");
    await call("/api/safety/heatmap?minLat=13&maxLat=13.05&minLng=80&maxLng=80.05&travelMode=WALK");
    assert.equal(lastGridQuery.travel_mode, "WALK");
    assert.equal((await call("/api/safety/heatmap?minLat=13.05&maxLat=13&minLng=80&maxLng=80.05")).status, 400, "inverted box");
    assert.equal((await call("/api/safety/heatmap?minLat=13")).status, 400, "missing params");
    assert.equal((await call("/api/safety/heatmap?minLat=13&maxLat=13.05&minLng=80&maxLng=80.05&stepMeters=50")).status, 400, "step too small");
    aiMode = "down";
    assert.equal((await call("/api/safety/heatmap?minLat=13&maxLat=13.05&minLng=80&maxLng=80.05")).status, 503);
    aiMode = "ok";
  });

  await t.test("malformed JSON is a 400, not a 500", async () => {
    const res = await fetch(`${base}/api/routes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{oops" });
    assert.equal(res.status, 400);
  });

  await t.test("there is NO guest access to private data", async () => {
    for (const path of ["/api/journeys/history", "/api/sos", "/api/emergency-contacts", "/api/auth/me", "/api/incidents/mine"]) {
      const r = await call(path);
      assert.equal(r.status, 401, `${path} must require sign-in`);
    }
    for (const [path, body] of [["/api/journeys", {}], ["/api/sos", {}], ["/api/reports", {}], ["/api/incidents", {}]]) {
      const r = await call(path, { method: "POST", body });
      assert.equal(r.status, 401, `POST ${path} must require sign-in`);
    }
  });

  await t.test("a valid token still cannot save data when the database is down (no silent in-memory fallback)", async () => {
    const r = await call("/api/journeys/history", { token: "dev:alice@example.com" });
    assert.equal(r.status, 503);
    assert.match(r.body.message, /database/i);
  });

  await t.test("a forged token is rejected when Firebase is not configured", async () => {
    const r = await call("/api/journeys/history", { token: "not-a-real-token" });
    assert.ok([401, 503].includes(r.status));
    assert.notEqual(r.status, 200);
  });

  await t.test("CORS only allows listed browser origins", async () => {
    const allowed = await fetch(`${base}/health`, { headers: { Origin: "http://localhost:8081" } });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:8081");
    const blocked = await fetch(`${base}/health`, { headers: { Origin: "https://evil.example" } });
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
  });

  await t.test("health reports database state honestly", async () => {
    const r = await call("/health");
    assert.equal(r.body.database, "unavailable");
  });
});
