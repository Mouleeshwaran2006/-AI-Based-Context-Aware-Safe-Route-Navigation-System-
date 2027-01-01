/**
 * Free map services, no API keys or billing:
 *   - routing   : OSRM (OpenStreetMap data)         https://project-osrm.org
 *   - geocoding : Nominatim (OpenStreetMap data)    https://nominatim.org
 *
 * IMPORTANT notes
 *  - The public OSRM demo server and public Nominatim are for light, fair use (demos, student
 *    projects). Nominatim requires an identifying User-Agent and at most 1 request/second;
 *    this module enforces both and caches results. For real traffic, self-host OSRM/Nominatim
 *    (Docker) and change OSRM_BASE_URL / NOMINATIM_BASE_URL - no code changes needed.
 *  - The public OSRM demo only serves a car profile.
 *  - If a provider fails we return an error. We NEVER invent routes: a made-up route in a
 *    safety application is worse than no route.
 */

const environment = require("../config/environment");
const ApiError = require("../utils/ApiError");
const { haversineMeters, validCoordinate } = require("../utils/geo");
const { decodePolyline } = require("../utils/polyline");

// ------------------------------------------------------------------ small helpers
async function fetchJson(url, options = {}, { retries = 1 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(environment.mapsTimeoutMs),
      });
      if (response.status === 429 || response.status >= 500) {
        lastError = new Error(`HTTP ${response.status}`);
        await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
        continue;
      }
      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return { ok: response.ok, status: response.status, body };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error("request failed");
}

// ------------------------------------------------------------------ geocoding (Nominatim)
const geocodeCache = new Map(); // normalised query -> { value, expires }
const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000;
const GEOCODE_CACHE_MAX = 500;

let nextGeocodeSlot = 0;
async function waitForGeocodeSlot() {
  const now = Date.now();
  const slot = Math.max(now, nextGeocodeSlot);
  nextGeocodeSlot = slot + environment.geocoderMinIntervalMs;
  if (slot > now) {
    await new Promise((resolve) => setTimeout(resolve, slot - now));
  }
}

async function geocodeAddress(address) {
  const key = address.trim().toLowerCase().replace(/\s+/g, " ");
  const cached = geocodeCache.get(key);
  if (cached && cached.expires > Date.now()) {
    return cached.value;
  }

  const url = new URL(`${environment.nominatimBaseUrl}/search`);
  url.searchParams.set("q", address);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("addressdetails", "0");
  if (environment.geocoderCountryCodes) {
    url.searchParams.set("countrycodes", environment.geocoderCountryCodes);
  }
  // Prefer (not force) results inside Tamil Nadu: west,north,east,south
  url.searchParams.set("viewbox", "76.1,13.7,80.5,7.9");
  if (environment.geocoderContactEmail) {
    url.searchParams.set("email", environment.geocoderContactEmail);
  }

  await waitForGeocodeSlot();

  let result;
  try {
    result = await fetchJson(url, {
      headers: { "User-Agent": environment.geocoderUserAgent, Accept: "application/json" },
    });
  } catch {
    throw new ApiError(502, "The address search service is temporarily unavailable. Please try again.");
  }

  if (!result.ok || !Array.isArray(result.body)) {
    throw new ApiError(502, "The address search service returned an unexpected response.");
  }
  if (result.body.length === 0) {
    throw new ApiError(404, "No matching destination was found. Try adding the area or city name.");
  }

  const hit = result.body[0];
  const latitude = Number(hit.lat);
  const longitude = Number(hit.lon);
  if (!validCoordinate({ latitude, longitude })) {
    throw new ApiError(502, "The address search service returned invalid coordinates.");
  }

  const value = {
    formattedAddress: hit.display_name,
    coordinate: { latitude, longitude },
  };
  if (geocodeCache.size >= GEOCODE_CACHE_MAX) {
    geocodeCache.delete(geocodeCache.keys().next().value);
  }
  geocodeCache.set(key, { value, expires: Date.now() + GEOCODE_TTL_MS });
  return value;
}

// ------------------------------------------------------------------ routing (OSRM)
const MODIFIER_TO_MANEUVER = {
  left: "turn-left",
  "sharp left": "turn-sharp-left",
  "slight left": "turn-slight-left",
  right: "turn-right",
  "sharp right": "turn-sharp-right",
  "slight right": "turn-slight-right",
  straight: "straight",
  uturn: "uturn",
};

function maneuverFor(step) {
  const { type, modifier } = step.maneuver || {};
  if (type === "depart") return "depart";
  if (type === "arrive") return "arrive";
  if (type === "roundabout" || type === "rotary" || type === "roundabout turn") return "roundabout";
  if (type === "merge") return "merge";
  if (type === "on ramp" || type === "off ramp") return "ramp";
  return MODIFIER_TO_MANEUVER[modifier] || "straight";
}

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
function compassFor(bearing) {
  return Number.isFinite(bearing) ? COMPASS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8] : "forward";
}

function instructionFor(step) {
  const { type, modifier, exit, bearing_after: bearingAfter } = step.maneuver || {};
  const road = step.name ? ` onto ${step.name}` : "";
  const onRoad = step.name ? ` on ${step.name}` : "";
  const dir = modifier ? modifier.replace("uturn", "U-turn") : "";

  switch (type) {
    case "depart":
      return `Head ${compassFor(bearingAfter)}${onRoad}`;
    case "arrive":
      return dir ? `Arrive at your destination, on the ${dir}` : "Arrive at your destination";
    case "turn":
    case "end of road":
      return `Turn ${dir}${road}`;
    case "new name":
    case "continue":
      return step.name ? `Continue${onRoad}` : "Continue straight";
    case "merge":
      return `Merge ${dir}${road}`.trim();
    case "on ramp":
      return `Take the ramp ${dir}${road}`.replace("  ", " ");
    case "off ramp":
      return `Take the exit ${dir}${road}`.replace("  ", " ");
    case "fork":
      return `Keep ${dir || "straight"} at the fork${road}`;
    case "roundabout":
    case "rotary":
      return `At the roundabout, take exit ${exit || ""}${road}`.replace("exit ", exit ? "exit " : "the exit");
    case "exit roundabout":
    case "exit rotary":
      return `Exit the roundabout${road}`;
    default:
      return dir ? `Go ${dir}${road}` : `Continue${onRoad}`;
  }
}

function toLatLng(location) {
  return Array.isArray(location) ? { latitude: location[1], longitude: location[0] } : null;
}

function buildSteps(osrmRoute) {
  const raw = (osrmRoute.legs || []).flatMap((leg) => leg.steps || []);
  const lastPoint = decodePolyline(osrmRoute.geometry).at(-1);
  return raw.map((step, index) => {
    const start = toLatLng(step.maneuver?.location) || lastPoint;
    const nextStart = raw[index + 1] ? toLatLng(raw[index + 1].maneuver?.location) : null;
    return {
      instruction: instructionFor(step),
      maneuver: maneuverFor(step),
      roadName: step.name || "Unnamed road",
      distanceMeters: Math.round(step.distance || 0),
      durationSeconds: Math.round(step.duration || 0),
      startLocation: start,
      endLocation: nextStart || lastPoint || start,
    };
  });
}

const TRAVEL_MODES = ["DRIVE", "WALK"];

async function getRouteAlternatives(source, destination, travelMode = "DRIVE") {
  if (!TRAVEL_MODES.includes(travelMode)) {
    throw new ApiError(400, `Unsupported travel mode "${travelMode}". Use DRIVE or WALK.`);
  }
  const walking = travelMode === "WALK";
  const crowFlyKm = haversineMeters(source, destination) / 1000;
  if (walking && crowFlyKm > environment.maxWalkDistanceKm) {
    throw new ApiError(
      400,
      `This walk is ${Math.round(crowFlyKm)} km in a straight line. Walking routes are limited to ${environment.maxWalkDistanceKm} km: choose driving for longer trips.`,
    );
  }
  if (crowFlyKm > environment.maxJourneyDistanceKm) {
    throw new ApiError(
      400,
      `This journey is ${Math.round(crowFlyKm)} km away. Safe Route is designed for journeys under ${environment.maxJourneyDistanceKm} km.`,
    );
  }

  const coords = `${source.longitude},${source.latitude};${destination.longitude},${destination.latitude}`;
  const baseUrl = walking ? environment.osrmFootBaseUrl : environment.osrmBaseUrl;
  const url = new URL(`${baseUrl}/route/v1/${environment.osrmProfile}/${coords}`);
  url.searchParams.set("alternatives", "3");
  url.searchParams.set("steps", "true");
  url.searchParams.set("geometries", "polyline");
  url.searchParams.set("overview", "full");

  let result;
  try {
    result = await fetchJson(url, { headers: { "User-Agent": environment.geocoderUserAgent } });
  } catch {
    throw new ApiError(502, "The routing service is temporarily unavailable. Please try again in a moment.");
  }

  const data = result.body;
  if (data?.code === "NoRoute" || (data?.code === "Ok" && (!data.routes || data.routes.length === 0))) {
    throw new ApiError(404, walking ? "No walkable route was found between these two places." : "No drivable route was found between these two places.");
  }
  if (!result.ok || data?.code !== "Ok" || !Array.isArray(data.routes)) {
    throw new ApiError(502, "The routing service could not calculate this journey.");
  }

  return data.routes.map((route, index) => {
    if (typeof route.geometry !== "string" || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
      throw new ApiError(502, "The routing service returned incomplete route data.");
    }
    return {
      id: `route-${index + 1}`,
      name: `Route ${String.fromCharCode(65 + index)}`,
      distanceMeters: Math.round(route.distance),
      durationSeconds: Math.round(route.duration),
      encodedPolyline: route.geometry,
      coordinates: decodePolyline(route.geometry),
      steps: buildSteps(route),
    };
  });
}

function _resetCachesForTests() {
  geocodeCache.clear();
  nextGeocodeSlot = 0;
}

module.exports = { geocodeAddress, getRouteAlternatives, _resetCachesForTests };
