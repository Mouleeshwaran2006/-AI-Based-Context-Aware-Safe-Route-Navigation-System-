const environment = require("../config/environment");
const ApiError = require("../utils/ApiError");
const GOOGLE_REQUEST_TIMEOUT_MS = 12_000;

/**
 * Resolve a destination query with the server-side Geocoding API key.
 */
async function geocodeAddress(address) {
  if (!environment.googleMapsApiKey) {
    throw new ApiError(503, "Google Maps is not configured on the server.");
  }

  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("address", address);
  url.searchParams.set("key", environment.googleMapsApiKey);

  let response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(GOOGLE_REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(502, "Google Maps geocoding is temporarily unavailable.");
  }

  if (!response.ok) {
    throw new ApiError(502, "Google Maps geocoding is temporarily unavailable.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(502, "Google Maps returned an invalid geocoding response.");
  }

  if (data.status === "ZERO_RESULTS") {
    throw new ApiError(404, "No matching destination was found.");
  }

  if (data.status !== "OK" || !data.results?.[0]?.geometry?.location) {
    const providerDetail =
      typeof data.error_message === "string"
        ? `: ${data.error_message.slice(0, 300)}`
        : "";
    throw new ApiError(
      502,
      `Google Maps geocoding failed (${data.status || "unknown status"})${providerDetail}`,
    );
  }

  const result = data.results[0];
  const { lat, lng } = result.geometry.location;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    throw new ApiError(502, "Google Maps returned invalid destination coordinates.");
  }

  return {
    formattedAddress: result.formatted_address,
    coordinate: {
      latitude: lat,
      longitude: lng,
    },
  };
}

async function getRouteAlternatives(source, destination) {
  if (!environment.googleMapsApiKey) {
    throw new ApiError(503, "Google Maps is not configured on the server.");
  }

  let response;
  try {
    response = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": environment.googleMapsApiKey,
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: source.latitude,
                longitude: source.longitude,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: destination.latitude,
                longitude: destination.longitude,
              },
            },
          },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
          computeAlternativeRoutes: true,
          polylineQuality: "OVERVIEW",
          languageCode: "en",
          units: "METRIC",
        }),
        signal: AbortSignal.timeout(GOOGLE_REQUEST_TIMEOUT_MS),
      },
    );
  } catch {
    throw new ApiError(502, "Google Routes is temporarily unavailable.");
  }

  if (!response.ok) {
    throw new ApiError(502, "Google Routes could not calculate this journey.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(502, "Google Routes returned an invalid response.");
  }

  if (!Array.isArray(data.routes) || data.routes.length === 0) {
    throw new ApiError(404, "Google Routes found no routes for this journey.");
  }

  return data.routes.map((route, index) => {
    const durationMatch =
      typeof route.duration === "string" &&
      route.duration.match(/^(\d+(?:\.\d+)?)s$/);
    const encodedPolyline = route.polyline?.encodedPolyline;

    if (
      !Number.isFinite(route.distanceMeters) ||
      !durationMatch ||
      typeof encodedPolyline !== "string" ||
      encodedPolyline.length === 0
    ) {
      throw new ApiError(502, "Google Routes returned incomplete route data.");
    }

    return {
      id: `route-${index + 1}`,
      name: `Route ${String.fromCharCode(65 + index)}`,
      distanceMeters: route.distanceMeters,
      durationSeconds: Number(durationMatch[1]),
      encodedPolyline,
      safetyScore: null,
      riskLevel: "UNKNOWN",
    };
  });
}

module.exports = { geocodeAddress, getRouteAlternatives };
