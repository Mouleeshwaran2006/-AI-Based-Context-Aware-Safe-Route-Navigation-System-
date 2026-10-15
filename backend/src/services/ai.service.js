const environment = require("../config/environment");

/**
 * Calls the Python FastAPI service to assess route safety.
 * The AI endpoint must be running at AI_SERVICE_URL/assess-route.
 */
async function assessRouteSafety(routeData) {
  const response = await fetch(
    `${environment.aiServiceUrl}/assess-route`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(routeData),
      signal: AbortSignal.timeout(10000),
    }
  );

  if (!response.ok) {
    throw new Error(`AI service returned HTTP ${response.status}.`);
  }

  return response.json();
}

module.exports = { assessRouteSafety };
