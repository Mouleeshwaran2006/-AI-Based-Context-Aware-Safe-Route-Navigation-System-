/** Client for the Python AI service (the single source of safety scoring). */
const environment = require("../config/environment");

const UNAVAILABLE_MESSAGE =
  "Safety scoring is temporarily unavailable, so routes are shown without safety scores. Use extra caution.";

async function assessRoutes(routes, { hour, travelMode = "DRIVE", crowdReports = [], verifiedIncidents = [] } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (environment.aiServiceApiKey) headers["X-Internal-Key"] = environment.aiServiceApiKey;

  try {
    const response = await fetch(`${environment.aiServiceUrl}/assess-route`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        routes: routes.map((r) => ({
          id: r.id,
          name: r.name,
          distanceMeters: r.distanceMeters,
          durationSeconds: r.durationSeconds,
          coordinates: r.coordinates,
        })),
        hour,
        travelMode,
        crowdReports,
        verifiedIncidents,
      }),
      signal: AbortSignal.timeout(environment.aiTimeoutMs),
    });
    if (!response.ok) {
      return { available: false, message: UNAVAILABLE_MESSAGE, detail: `AI service returned HTTP ${response.status}` };
    }
    const data = await response.json();
    return { available: true, data };
  } catch (error) {
    return { available: false, message: UNAVAILABLE_MESSAGE, detail: error.message };
  }
}

/** Attach AI results to the route objects (matched by id), in the AI's recommended order. */
function mergeAssessment(routes, assessment) {
  if (!assessment.available) {
    return {
      routes: routes.map((r) => ({
        ...r,
        safetyScore: null,
        riskScore: null,
        riskLevel: "UNKNOWN",
        warnings: [],
        hotspots: [],
        segments: [],
      })),
      recommendedRouteId: routes[0]?.id ?? null,
      aiExplanation: assessment.message,
      aiStatus: { available: false, message: assessment.message },
    };
  }
  const { data } = assessment;
  const byId = new Map(routes.map((r) => [r.id, r]));
  const merged = data.routes
    .map((scored) => (byId.has(scored.id) ? { ...byId.get(scored.id), ...scored } : null))
    .filter(Boolean);
  return {
    routes: merged,
    recommendedRouteId: data.recommendedRouteId,
    aiExplanation: data.aiExplanation,
    aiStatus: {
      available: true,
      modelType: data.modelType,
      dataProvenance: data.dataProvenance,
      hour: data.hour,
    },
  };
}

async function fetchDatasetIncidents(limit = 200) {
  const headers = environment.aiServiceApiKey ? { "X-Internal-Key": environment.aiServiceApiKey } : {};
  try {
    const response = await fetch(`${environment.aiServiceUrl}/incidents?limit=${limit}`, {
      headers,
      signal: AbortSignal.timeout(environment.aiTimeoutMs),
    });
    if (!response.ok) return { records: [], provenance: null };
    const data = await response.json();
    return { records: data.records || [], provenance: data.provenance || null };
  } catch {
    return { records: [], provenance: null };
  }
}

async function fetchRiskGrid({ minLat, minLng, maxLat, maxLng, stepMeters, hour, travelMode = "DRIVE" }) {
  const url = new URL(`${environment.aiServiceUrl}/risk-grid`);
  url.searchParams.set("min_lat", minLat);
  url.searchParams.set("min_lng", minLng);
  url.searchParams.set("max_lat", maxLat);
  url.searchParams.set("max_lng", maxLng);
  url.searchParams.set("step_m", stepMeters);
  if (Number.isInteger(hour)) url.searchParams.set("hour", hour);
  url.searchParams.set("travel_mode", travelMode);
  const headers = environment.aiServiceApiKey ? { "X-Internal-Key": environment.aiServiceApiKey } : {};
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(environment.aiTimeoutMs) });
    const data = await response.json().catch(() => null);
    if (!response.ok) return { available: response.status === 400, status: response.status, message: data?.detail || UNAVAILABLE_MESSAGE };
    return { available: true, data };
  } catch (error) {
    return { available: false, message: UNAVAILABLE_MESSAGE, detail: error.message };
  }
}

module.exports = { assessRoutes, mergeAssessment, fetchDatasetIncidents, fetchRiskGrid, UNAVAILABLE_MESSAGE };
