const assert = require("node:assert/strict");
const test = require("node:test");

const environment = require("../src/config/environment");
const {
  geocodeAddress,
  getRouteAlternatives,
} = require("../src/services/maps.service");

const originalFetch = global.fetch;
const originalApiKey = environment.googleMapsApiKey;

test.after(() => {
  global.fetch = originalFetch;
  environment.googleMapsApiKey = originalApiKey;
});

test("geocodes an address into a normalized coordinate", async () => {
  environment.googleMapsApiKey = "test-server-key";
  let requestedUrl;
  global.fetch = async (url) => {
    requestedUrl = new URL(url);
    return {
      ok: true,
      json: async () => ({
        status: "OK",
        results: [
          {
            formatted_address: "Test Road, Chennai",
            geometry: { location: { lat: 13.08, lng: 80.27 } },
          },
        ],
      }),
    };
  };

  const result = await geocodeAddress("Test Road");

  assert.equal(requestedUrl.searchParams.get("address"), "Test Road");
  assert.equal(requestedUrl.searchParams.get("key"), "test-server-key");
  assert.deepEqual(result, {
    formattedAddress: "Test Road, Chennai",
    coordinate: { latitude: 13.08, longitude: 80.27 },
  });
});

test("includes the provider status when geocoding is denied", async () => {
  environment.googleMapsApiKey = "test-server-key";
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      status: "REQUEST_DENIED",
      error_message: "This API project is not authorized to use this API.",
    }),
  });

  await assert.rejects(
    geocodeAddress("Velachery, Chennai"),
    {
      statusCode: 502,
      message:
        "Google Maps geocoding failed (REQUEST_DENIED): This API project is not authorized to use this API.",
    },
  );
});

test("requests driving alternatives and normalizes route metadata", async () => {
  environment.googleMapsApiKey = "test-server-key";
  let requestOptions;
  global.fetch = async (_url, options) => {
    requestOptions = options;
    return {
      ok: true,
      json: async () => ({
        routes: [
          {
            distanceMeters: 3200,
            duration: "420s",
            polyline: { encodedPolyline: "encoded-route" },
          },
        ],
      }),
    };
  };

  const routes = await getRouteAlternatives(
    { latitude: 13, longitude: 80 },
    { latitude: 13.1, longitude: 80.1 },
  );

  const requestBody = JSON.parse(requestOptions.body);
  assert.equal(requestOptions.headers["X-Goog-Api-Key"], "test-server-key");
  assert.equal(requestBody.travelMode, "DRIVE");
  assert.equal(requestBody.computeAlternativeRoutes, true);
  assert.deepEqual(routes, [
    {
      id: "route-1",
      name: "Route A",
      distanceMeters: 3200,
      durationSeconds: 420,
      encodedPolyline: "encoded-route",
      safetyScore: null,
      riskLevel: "UNKNOWN",
    },
  ]);
});

test("does not call Google when the server Maps key is missing", async () => {
  environment.googleMapsApiKey = undefined;
  let called = false;
  global.fetch = async () => {
    called = true;
    throw new Error("fetch should not be called");
  };

  await assert.rejects(
    getRouteAlternatives(
      { latitude: 13, longitude: 80 },
      { latitude: 13.1, longitude: 80.1 },
    ),
    { statusCode: 503 },
  );
  assert.equal(called, false);
});

test("rejects provider route data with a malformed duration", async () => {
  environment.googleMapsApiKey = "test-server-key";
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      routes: [
        {
          distanceMeters: 3200,
          duration: "seven minutes",
          polyline: { encodedPolyline: "encoded-route" },
        },
      ],
    }),
  });

  await assert.rejects(
    getRouteAlternatives(
      { latitude: 13, longitude: 80 },
      { latitude: 13.1, longitude: 80.1 },
    ),
    { statusCode: 502 },
  );
});
