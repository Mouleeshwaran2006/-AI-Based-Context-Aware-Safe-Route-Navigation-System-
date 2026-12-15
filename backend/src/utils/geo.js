const EARTH_RADIUS_M = 6371008.8;
const toRad = (deg) => (deg * Math.PI) / 180;

function haversineMeters(a, b) {
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Distance (m) from point p to segment a-b using a local flat projection (fine at city scale). */
function pointToSegmentMeters(p, a, b) {
  const lat0 = toRad(p.latitude);
  const kx = Math.cos(lat0) * EARTH_RADIUS_M;
  const ky = EARTH_RADIUS_M;
  const px = toRad(p.longitude) * kx;
  const py = toRad(p.latitude) * ky;
  const ax = toRad(a.longitude) * kx;
  const ay = toRad(a.latitude) * ky;
  const bx = toRad(b.longitude) * kx;
  const by = toRad(b.latitude) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Find the closest point on a polyline. To avoid snapping to a later overlapping part of the route
 * (loops, out-and-back roads) the search is limited to a forward window starting at fromIndex.
 * Returns { index, distanceMeters } where index is the start vertex of the closest segment.
 */
function nearestOnPolyline(coords, point, fromIndex = 0, windowSize = 80) {
  if (!Array.isArray(coords) || coords.length < 2) {
    return { index: 0, distanceMeters: Infinity };
  }
  const start = Math.max(0, Math.min(fromIndex - 2, coords.length - 2));
  const end = Math.min(coords.length - 1, start + windowSize);
  let best = { index: start, distanceMeters: Infinity };
  for (let i = start; i < end; i += 1) {
    const d = pointToSegmentMeters(point, coords[i], coords[i + 1]);
    if (d < best.distanceMeters) {
      best = { index: i, distanceMeters: d };
    }
  }
  return best;
}

function validCoordinate(point) {
  return (
    !!point &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

function boundingBox(points, paddingMeters = 0) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const p of points) {
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  }
  const latPad = paddingMeters / 111320;
  const lngPad = paddingMeters / (111320 * Math.max(0.2, Math.cos(toRad((minLat + maxLat) / 2))));
  return { minLat: minLat - latPad, maxLat: maxLat + latPad, minLng: minLng - lngPad, maxLng: maxLng + lngPad };
}

module.exports = {
  haversineMeters,
  pointToSegmentMeters,
  nearestOnPolyline,
  validCoordinate,
  boundingBox,
};
