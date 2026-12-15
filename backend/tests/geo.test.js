const test = require("node:test");
const assert = require("node:assert/strict");
const { encodePolyline, decodePolyline } = require("../src/utils/polyline");
const { haversineMeters, nearestOnPolyline, pointToSegmentMeters, boundingBox } = require("../src/utils/geo");

test("polyline encode/decode round trip (known Google sample)", () => {
  const pts = [
    { latitude: 38.5, longitude: -120.2 },
    { latitude: 40.7, longitude: -120.95 },
    { latitude: 43.252, longitude: -126.453 },
  ];
  const encoded = encodePolyline(pts);
  assert.equal(encoded, "_p~iF~ps|U_ulLnnqC_mqNvxq`@");
  const back = decodePolyline(encoded);
  back.forEach((p, i) => {
    assert.ok(Math.abs(p.latitude - pts[i].latitude) < 1e-5);
    assert.ok(Math.abs(p.longitude - pts[i].longitude) < 1e-5);
  });
  assert.deepEqual(decodePolyline(""), []);
  assert.deepEqual(decodePolyline(undefined), []);
});

test("haversine is about right", () => {
  const d = haversineMeters({ latitude: 13.0827, longitude: 80.2707 }, { latitude: 13.0405, longitude: 80.2337 });
  assert.ok(d > 5500 && d < 7500);
});

test("point to segment distance", () => {
  const a = { latitude: 13.0, longitude: 80.0 };
  const b = { latitude: 13.0, longitude: 80.01 };
  const p = { latitude: 13.0009, longitude: 80.005 }; // ~100 m north of the middle
  const d = pointToSegmentMeters(p, a, b);
  assert.ok(d > 95 && d < 105, `got ${d}`);
});

test("nearestOnPolyline does not jump to a later overlapping stretch", () => {
  // Out-and-back road: the return leg overlaps the outbound leg
  const out = Array.from({ length: 11 }, (_, i) => ({ latitude: 13.0, longitude: 80.0 + i * 0.001 }));
  const back = [...out].reverse().slice(1);
  const coords = [...out, ...back];
  const here = { latitude: 13.0, longitude: 80.003 };
  const early = nearestOnPolyline(coords, here, 0, 6);
  assert.ok(early.index <= 4, `should stay on the outbound leg, got ${early.index}`);
});

test("boundingBox pads in metres", () => {
  const bb = boundingBox([{ latitude: 13, longitude: 80 }, { latitude: 13.01, longitude: 80.01 }], 1000);
  assert.ok(bb.minLat < 13 - 0.008 && bb.maxLat > 13.01 + 0.008);
});
