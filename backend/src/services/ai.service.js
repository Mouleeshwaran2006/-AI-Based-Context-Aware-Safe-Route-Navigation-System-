const environment = require("../config/environment");

/**
 * Fallback route assessment calculation if the Python AI service is unreachable.
 * Ensures backend reliability and zero downtime.
 */
function localFallbackAssessment(route, context = {}) {
  const distance = route.distanceMeters || 1000;
  const distanceKm = Math.max(0.2, distance / 1000);
  const incidentCount = route.incidentCount || 0;
  const recentIncidents = route.recentIncidents || 0;

  // Incident factor (I)
  const incidentRate = (incidentCount * 0.6 + recentIncidents * 1.4) / distanceKm;
  const incidentFactor = Math.min(1.0, Math.max(0.0, incidentRate * 0.22));

  // Crowd factor (C)
  const crowdDensity = route.crowdDensity !== undefined ? route.crowdDensity : 0.55;
  const crowdRisk = 1.0 - (0.85 * crowdDensity + 0.15);

  // Time factor (T)
  const hour = context.hour !== undefined ? context.hour : new Date().getHours();
  let timeFactor = 0.15;
  if (hour >= 23 || hour < 4) {
    timeFactor = 1.0;
  } else if (hour >= 21 || hour < 6) {
    timeFactor = 0.75;
  } else if (hour >= 18) {
    timeFactor = 0.50;
  }

  // Emergency access (E) & Lighting (L)
  const emergencyAccess = route.emergencyAccess !== undefined ? route.emergencyAccess : 0.60;
  const lightingLevel = route.lightingLevel !== undefined ? route.lightingLevel : 0.70;

  const rawRisk =
    0.35 * incidentFactor +
    0.25 * crowdRisk +
    0.20 * timeFactor +
    0.10 * (1.0 - emergencyAccess) +
    0.10 * (1.0 - lightingLevel);

  const riskScore = Math.round(Math.max(0, Math.min(100, rawRisk * 100)) * 10) / 10;
  const safetyScore = Math.round(Math.max(0, Math.min(100, 100 - riskScore)) * 10) / 10;

  let riskLevel = "LOWER";
  if (safetyScore < 38) {
    riskLevel = "HIGH";
  } else if (safetyScore < 55) {
    riskLevel = "ELEVATED";
  } else if (safetyScore < 75) {
    riskLevel = "MODERATE";
  }

  const recommendations = [];
  if (safetyScore >= 75) {
    recommendations.push("Recommended route: high lighting and verified low incident rate.");
  } else if (safetyScore < 45) {
    recommendations.push("Exercise increased vigilance along this route.");
  }
  if (incidentFactor > 0.4) {
    recommendations.push("Recent incidents have been reported in this vicinity.");
  }
  if (lightingLevel < 0.5) {
    recommendations.push("Certain sections have reported poor street lighting.");
  }
  if (timeFactor >= 0.7) {
    recommendations.push("Nighttime travel advised on main arterial roads only.");
  }
  if (recommendations.length === 0) {
    recommendations.push("Route is clear and evaluated as normal.");
  }

  return {
    ...route,
    safetyScore,
    riskScore,
    riskLevel,
    factorBreakdown: {
      incident_factor: Math.round(incidentFactor * 100) / 100,
      crowd_risk: Math.round(crowdRisk * 100) / 100,
      time_factor: Math.round(timeFactor * 100) / 100,
      emergency_access: Math.round(emergencyAccess * 100) / 100,
      lighting_level: Math.round(lightingLevel * 100) / 100,
    },
    recommendations,
  };
}

/**
 * Calls Python FastAPI service to assess route safety for a single route.
 */
async function assessRouteSafety(routeData) {
  try {
    const response = await fetch(`${environment.aiServiceUrl}/assess-route`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(routeData),
      signal: AbortSignal.timeout(1500),
    });

    if (!response.ok) {
      throw new Error(`AI service returned HTTP ${response.status}`);
    }

    return await response.json();
  } catch (error) {
    console.warn(`[AI Service] Fallback invoked for route: ${error.message}`);
    return localFallbackAssessment(routeData);
  }
}

/**
 * Calls Python FastAPI service to batch assess, rank, and select recommended route.
 */
async function assessRoutesBatch(routes, context = {}) {
  if (!Array.isArray(routes) || routes.length === 0) {
    return [];
  }

  try {
    const response = await fetch(`${environment.aiServiceUrl}/assess-routes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        routes,
        timeOfDay: context.timeOfDay,
        hour: context.hour,
      }),
      signal: AbortSignal.timeout(1500),
    });

    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.routes) && data.routes.length > 0) {
        return data.routes;
      }
    }
  } catch (error) {
    console.warn(`[AI Service] Batch fallback invoked: ${error.message}`);
  }

  // Graceful fallback route ranking
  const assessed = routes.map((r) => localFallbackAssessment(r, context));
  const minDur = Math.min(...assessed.map((r) => r.durationSeconds || 1));

  assessed.forEach((r) => {
    const durPenalty = Math.min(
      100,
      Math.max(0, (((r.durationSeconds || minDur) - minDur) / minDur) * 100)
    );
    const riskPenalty = r.riskScore >= 50 ? 30 : r.riskScore >= 35 ? 15 : 0;
    r._cost = 0.8 * r.riskScore + 0.2 * durPenalty + riskPenalty;
  });

  assessed.sort((a, b) => a._cost - b._cost);
  assessed.forEach((r, idx) => {
    r.isRecommended = idx === 0;
    delete r._cost;
  });

  return assessed;
}

module.exports = {
  assessRouteSafety,
  assessRoutesBatch,
};
