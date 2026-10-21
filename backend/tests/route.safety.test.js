const assert = require("node:assert/strict");
const test = require("node:test");

const { assessRoutesBatch } = require("../src/services/ai.service");
const { calculateDistanceMeters } = require("../src/services/dynamicRouteService");

test("calculates distance between two coordinates accurately", () => {
  // Chennai Central (13.0827, 80.2707) to Egmore (13.0805, 80.2612) ~ 1.05 km
  const dist = calculateDistanceMeters(13.0827, 80.2707, 13.0805, 80.2612);
  assert.ok(dist > 800 && dist < 1500, `Expected distance ~1km, got ${dist}`);
});

test("assesses batch routes with local fallback and ranks safest route first", async () => {
  const candidateRoutes = [
    {
      id: "route-danger",
      name: "Dangerous Shortcut",
      distanceMeters: 1200,
      durationSeconds: 300,
      incidentCount: 5,
      recentIncidents: 3,
      crowdDensity: 0.1,
      lightingLevel: 0.2,
      emergencyAccess: 0.1,
    },
    {
      id: "route-safe",
      name: "Safe Main Boulevard",
      distanceMeters: 1800,
      durationSeconds: 420,
      incidentCount: 0,
      recentIncidents: 0,
      crowdDensity: 0.8,
      lightingLevel: 0.9,
      emergencyAccess: 0.8,
    },
  ];

  const assessed = await assessRoutesBatch(candidateRoutes, {
    timeOfDay: "night",
    hour: 23,
  });

  assert.equal(assessed.length, 2);

  const safeRoute = assessed.find((r) => r.id === "route-safe");
  const dangerRoute = assessed.find((r) => r.id === "route-danger");

  assert.ok(safeRoute.safetyScore > dangerRoute.safetyScore, "Safe route score should exceed dangerous route");
  assert.ok(["LOWER", "MODERATE"].includes(safeRoute.riskLevel));
  assert.ok(["ELEVATED", "HIGH"].includes(dangerRoute.riskLevel));

  // Recommended route should be the safe route
  assert.equal(assessed[0].id, "route-safe");
  assert.equal(assessed[0].isRecommended, true);
});
