const test = require("node:test");
const assert = require("node:assert/strict");
const { createMonitor } = require("../src/services/journeyMonitor");
const { encodePolyline } = require("../src/utils/polyline");

// A straight 3 km road heading east
const road = Array.from({ length: 31 }, (_, i) => ({ latitude: 13.0, longitude: 80.0 + i * 0.001 }));
const journey = {
  _id: "j1",
  encodedPolyline: encodePolyline(road),
  destination: { latitude: 13.0, longitude: 80.03 },
};
const at = (i, northMeters = 0, accuracy = 5) => ({
  latitude: road[i].latitude + northMeters / 111320,
  longitude: road[i].longitude,
  accuracy,
});

function harness({ planResult, options, travelMode } = {}) {
  let clock = 1_000_000;
  const seen = {};
  const events = [];
  const planner = {
    currentHour: () => 22,
    getRouteAlternatives: async (_from, _to, mode) => {
      seen.alternativesMode = mode;
      return [{ id: "route-1", name: "Route A", distanceMeters: 2000, durationSeconds: 300, coordinates: road.slice(10), encodedPolyline: "x" }];
    },
    _unused: async () => [{ id: "route-1", name: "Route A", distanceMeters: 2000, durationSeconds: 300, coordinates: road.slice(10), encodedPolyline: "x" }],
    assessAndMerge: async (routes, _hour, mode) => {
      seen.assessMode = mode;
      if (typeof planResult === "function") return planResult(routes);
      return { aiStatus: { available: true }, recommendedRouteId: routes[0].id, aiExplanation: "ok", routes: routes.map((r) => ({ ...r, riskScore: 20, safetyScore: 80, riskLevel: "LOWER", warnings: [] })) };
    },
  };
  const completed = [];
  const store = { markCompleted: async (id) => completed.push(id), saveLocation: async () => {} };
  const monitor = createMonitor({ planner, journeyStore: store, now: () => clock, options });
  monitor.register({ ...journey, travelMode });
  const emit = (event, payload) => events.push({ event, payload });
  return { monitor, events, completed, emit, seen, tick: (ms) => (clock += ms) };
}
const names = (events) => events.map((e) => e.event);

test("arrival is detected near the destination and the journey is completed", async () => {
  const h = harness();
  await h.monitor.handleLocation("j1", at(29, 0), h.emit);
  assert.ok(!names(h.events).includes("journey:arrived"));
  await h.monitor.handleLocation("j1", { latitude: 13.0, longitude: 80.02995, accuracy: 5 }, h.emit);
  assert.ok(names(h.events).includes("journey:arrived"));
  assert.deepEqual(h.completed, ["j1"]);
  assert.equal(h.monitor.has("j1"), false);
});

test("GPS drift (a couple of stray fixes) does not trigger a reroute", async () => {
  const h = harness();
  await h.monitor.handleLocation("j1", at(5, 150), h.emit);
  await h.monitor.handleLocation("j1", at(6, 150), h.emit);
  await h.monitor.handleLocation("j1", at(7, 0), h.emit); // back on route
  assert.ok(!names(h.events).includes("route:deviation"));
});

test("poor GPS accuracy widens the tolerance", async () => {
  const h = harness();
  for (let i = 5; i < 9; i += 1) await h.monitor.handleLocation("j1", at(i, 90, 80), h.emit); // 90 m off but +-80 m accuracy
  assert.ok(!names(h.events).includes("route:deviation"));
});

test("a real deviation offers alternatives from the current position", async () => {
  const h = harness();
  for (let i = 5; i < 8; i += 1) await h.monitor.handleLocation("j1", at(i, 300), h.emit);
  const types = names(h.events);
  assert.ok(types.includes("route:deviation"));
  const alt = h.events.find((e) => e.event === "route:alternatives");
  assert.ok(alt, "alternatives must be offered");
  assert.equal(alt.payload.reason, "deviation");
  assert.equal(alt.payload.routes[0].coordinates, undefined);
});

test("deviation alerts respect a cooldown", async () => {
  const h = harness();
  for (let i = 5; i < 8; i += 1) await h.monitor.handleLocation("j1", at(i, 300), h.emit);
  for (let i = 8; i < 12; i += 1) await h.monitor.handleLocation("j1", at(i, 300), h.emit);
  assert.equal(names(h.events).filter((n) => n === "route:deviation").length, 1);
});

test("a new report near the upcoming route triggers an immediate reassessment and a safer offer", async () => {
  let risk = 20;
  const h = harness({
    planResult: (routes) => {
      const current = routes.find((r) => r.id === "current");
      const scored = routes.map((r) => ({
        ...r,
        riskScore: r.id === "current" ? risk : 25,
        safetyScore: 100 - (r.id === "current" ? risk : 25),
        riskLevel: "MODERATE",
        warnings: [],
      }));
      const best = current ? scored.reduce((a, b) => (a.riskScore <= b.riskScore ? a : b)) : scored[0];
      return { aiStatus: { available: true }, recommendedRouteId: best.id, aiExplanation: "x", routes: scored };
    },
  });

  await h.monitor.handleLocation("j1", at(3), h.emit);
  h.tick(31_000);
  await h.monitor.handleLocation("j1", at(5), h.emit); // baseline assessment (risk 20)
  assert.ok(names(h.events).includes("route:risk_update"));
  assert.ok(!names(h.events).includes("route:alternatives"));

  risk = 45; // a new incident raised the risk ahead
  const marked = h.monitor.markDirtyNear({ latitude: 13.0, longitude: 80.012 });
  assert.equal(marked, 1);
  h.tick(1_000);
  await h.monitor.handleLocation("j1", at(6), h.emit);
  const alt = h.events.find((e) => e.event === "route:alternatives");
  assert.ok(alt, "a safer alternative should be offered");
  assert.equal(alt.payload.reason, "new_report");
  assert.equal(alt.payload.currentRiskScore, 45);
});

test("no alert if staying on the current route is still best", async () => {
  let risk = 20;
  const h = harness({
    planResult: (routes) => {
      const scored = routes.map((r) => ({ ...r, riskScore: r.id === "current" ? risk : 70, safetyScore: 100 - (r.id === "current" ? risk : 70), riskLevel: "MODERATE", warnings: [] }));
      const best = scored.reduce((a, b) => (a.riskScore <= b.riskScore ? a : b));
      return { aiStatus: { available: true }, recommendedRouteId: best.id, aiExplanation: "x", routes: scored };
    },
  });
  await h.monitor.handleLocation("j1", at(3), h.emit);
  h.tick(31_000);
  await h.monitor.handleLocation("j1", at(5), h.emit);
  risk = 50;
  h.monitor.markDirtyNear({ latitude: 13.0, longitude: 80.012 });
  h.tick(1_000);
  await h.monitor.handleLocation("j1", at(6), h.emit);
  assert.ok(!names(h.events).includes("route:alternatives"));
});

test("reports far from the route do not trigger reassessment", () => {
  const h = harness();
  assert.equal(h.monitor.markDirtyNear({ latitude: 13.05, longitude: 80.015 }), 0);
});

test("AI service outage never crashes monitoring or fabricates alerts", async () => {
  const h = harness({ planResult: (routes) => ({ aiStatus: { available: false }, recommendedRouteId: routes[0].id, routes }) });
  await h.monitor.handleLocation("j1", at(3), h.emit);
  h.tick(31_000);
  await h.monitor.handleLocation("j1", at(5), h.emit);
  assert.ok(!names(h.events).includes("route:risk_update"));
  assert.ok(!names(h.events).includes("route:alternatives"));
});

test("a walking journey keeps WALK mode when it looks for alternatives", async () => {
  const h = harness({ travelMode: "WALK" });
  for (let i = 5; i < 8; i += 1) await h.monitor.handleLocation("j1", at(i, 300), h.emit);
  assert.equal(h.seen.alternativesMode, "WALK");
  assert.equal(h.seen.assessMode, "WALK");
});

test("journeys default to DRIVE", async () => {
  const h = harness();
  for (let i = 5; i < 8; i += 1) await h.monitor.handleLocation("j1", at(i, 300), h.emit);
  assert.equal(h.seen.alternativesMode, "DRIVE");
});
