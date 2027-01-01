const test = require("node:test");
const assert = require("node:assert/strict");
const { line, osrmRoute, start, json } = require("./helpers/mockServers");

const A = { latitude: 13.0067, longitude: 80.2033 };
const B = { latitude: 13.0405, longitude: 80.2337 };

test("maps service (OSRM + Nominatim, no Google)", async (t) => {
  const calls = { osrm: [], foot: [], nominatim: [] };
  let osrmMode = "ok";
  let nominatimMode = "ok";

  const mock = await start({
    handler: (req, res) => {
      const url = new URL(req.url, "http://x");
      if (url.pathname.startsWith("/route/v1/")) {
        calls.osrm.push(url);
        if (osrmMode === "down") return json(res, 503, {});
        if (osrmMode === "noroute") return json(res, 200, { code: "NoRoute" });
        return json(res, 200, { code: "Ok", routes: [osrmRoute(line(A, B)), osrmRoute(line(A, B, 20, 0.01))] });
      }
      if (url.pathname === "/search") {
        calls.nominatim.push({ url, headers: req.headers });
        if (nominatimMode === "empty") return json(res, 200, []);
        return json(res, 200, [{ lat: "13.0418", lon: "80.2341", display_name: "T. Nagar, Chennai, Tamil Nadu, India" }]);
      }
      return json(res, 404, {});
    },
  });
  t.after(() => mock.close());
  // A separate server stands in for the FOSSGIS foot server, so we can prove which one is used
  const foot = await start({
    handler: (req, res) => {
      calls.foot.push(new URL(req.url, "http://x"));
      return json(res, 200, { code: "Ok", routes: [{ ...osrmRoute(line(A, B, 10)), distance: 6100, duration: 4400 }] });
    },
  });
  t.after(() => foot.close());

  process.env.OSRM_BASE_URL = mock.url;
  process.env.NOMINATIM_BASE_URL = mock.url;
  process.env.OSRM_FOOT_BASE_URL = foot.url;
  process.env.GEOCODER_USER_AGENT = "TestAgent/1.0 (tests)";
  process.env.GEOCODER_MIN_INTERVAL_MS = "1";
  process.env.MAPS_TIMEOUT_MS = "2000";
  const maps = require("../src/services/maps.service");

  await t.test("returns alternatives with decoded geometry and readable steps", async () => {
    const routes = await maps.getRouteAlternatives(A, B);
    assert.equal(routes.length, 2);
    assert.deepEqual(routes.map((r) => r.id), ["route-1", "route-2"]);
    assert.equal(routes[0].name, "Route A");
    assert.ok(routes[0].coordinates.length > 10);
    assert.ok(Math.abs(routes[0].coordinates[0].latitude - A.latitude) < 1e-4);
    const [depart, turn, arrive] = routes[0].steps;
    assert.equal(depart.instruction, "Head east on Mount Road");
    assert.equal(turn.maneuver, "turn-left");
    assert.equal(turn.instruction, "Turn left onto Anna Salai");
    assert.equal(arrive.maneuver, "arrive");
    assert.ok(turn.startLocation.latitude && turn.endLocation.latitude);
    const requested = calls.osrm.at(-1);
    assert.match(requested.pathname, /80\.2033,13\.0067;80\.2337,13\.0405$/); // lng,lat order
    assert.equal(requested.searchParams.get("alternatives"), "3");
  });

  await t.test("does NOT invent routes when the provider is down", async () => {
    osrmMode = "down";
    await assert.rejects(maps.getRouteAlternatives(A, B), (e) => e.statusCode === 502);
    osrmMode = "ok";
  });

  await t.test("NoRoute becomes a clear 404", async () => {
    osrmMode = "noroute";
    await assert.rejects(maps.getRouteAlternatives(A, B), (e) => e.statusCode === 404);
    osrmMode = "ok";
  });

  await t.test("rejects absurdly long journeys before calling the provider", async () => {
    const before = calls.osrm.length;
    await assert.rejects(maps.getRouteAlternatives(A, { latitude: 28.6, longitude: 77.2 }), (e) => e.statusCode === 400);
    assert.equal(calls.osrm.length, before);
  });

  await t.test("WALK uses the dedicated foot server, DRIVE never does", async () => {
    const before = { car: calls.osrm.length, foot: calls.foot.length };
    const walking = await maps.getRouteAlternatives(A, B, "WALK");
    assert.equal(calls.foot.length, before.foot + 1);
    assert.equal(calls.osrm.length, before.car, "walking must not touch the car-only server");
    assert.equal(walking[0].durationSeconds, 4400);
    await maps.getRouteAlternatives(A, B, "DRIVE");
    assert.equal(calls.foot.length, before.foot + 1);
    assert.equal(calls.osrm.length, before.car + 1);
  });

  await t.test("walking is limited to a realistic distance, unknown modes are rejected", async () => {
    const before = calls.foot.length;
    await assert.rejects(maps.getRouteAlternatives(A, { latitude: 13.5, longitude: 80.5 }, "WALK"), (e) => e.statusCode === 400 && /Walking routes are limited/.test(e.message));
    await assert.rejects(maps.getRouteAlternatives(A, B, "FLY"), (e) => e.statusCode === 400);
    assert.equal(calls.foot.length, before);
  });

  await t.test("geocodes with an identifying User-Agent, India bias, and caches", async () => {
    const first = await maps.geocodeAddress("T Nagar Chennai");
    assert.equal(first.coordinate.latitude, 13.0418);
    assert.match(first.formattedAddress, /T\. Nagar/);
    const sent = calls.nominatim.at(-1);
    assert.equal(sent.headers["user-agent"], "TestAgent/1.0 (tests)");
    assert.equal(sent.url.searchParams.get("countrycodes"), "in");

    const n = calls.nominatim.length;
    const second = await maps.geocodeAddress("  t nagar   chennai ");
    assert.deepEqual(second, first);
    assert.equal(calls.nominatim.length, n, "second lookup must come from cache");
  });

  await t.test("unknown address is a 404, not a guess", async () => {
    nominatimMode = "empty";
    await assert.rejects(maps.geocodeAddress("zzzz nowhere"), (e) => e.statusCode === 404);
  });
});
