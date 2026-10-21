"""
Context-Aware Safe Route Risk Assessment Model

Implements the multi-factor safety risk estimation formula:
R = 100 * (w_i * I + w_c * C + w_t * T + w_e * (1 - E) + w_l * (1 - L))
Normalized Safety Score S = max(0, min(100, 100 - R))

Features:
- I: Incident density and severity factor (0.0 - 1.0)
- C: Crowd risk factor (0.0: high crowd/busy safe street, 1.0: isolated/desolate)
- T: Time of day risk factor (0.0: broad daylight, 1.0: late night 11pm-4am)
- E: Emergency services proximity factor (0.0: far, 1.0: very close < 500m)
- L: Lighting level factor (0.0: dark/poorly lit, 1.0: bright/well-lit)
"""

from typing import List, Dict, Any, Optional
import math
from datetime import datetime


def compute_time_factor(time_str: Optional[str] = None, hour: Optional[int] = None) -> float:
    """
    Computes time-of-day risk factor T in [0.0, 1.0].
    Late night (22:00 - 04:59): 0.85 - 1.0
    Early morning (05:00 - 06:59): 0.40 - 0.50
    Daytime (07:00 - 17:59): 0.10 - 0.20
    Dusk/Evening (18:00 - 21:59): 0.45 - 0.70
    """
    if hour is None:
        if time_str:
            time_lower = time_str.lower()
            if "night" in time_lower or "late" in time_lower:
                return 0.90
            elif "evening" in time_lower or "dusk" in time_lower:
                return 0.60
            elif "morning" in time_lower:
                return 0.30
            elif "day" in time_lower or "afternoon" in time_lower:
                return 0.15
        current_hour = datetime.now().hour
    else:
        current_hour = hour

    if 23 <= current_hour or current_hour < 4:
        return 1.0
    elif 4 <= current_hour < 6:
        return 0.70
    elif 6 <= current_hour < 8:
        return 0.35
    elif 8 <= current_hour < 18:
        return 0.15
    elif 18 <= current_hour < 21:
        return 0.50
    else:  # 21 - 23
        return 0.80


def calculate_route_risk(
    incident_count: int = 0,
    recent_incidents: int = 0,
    incident_severity_avg: float = 0.5,
    crowd_density: float = 0.5,
    lighting_level: float = 0.7,
    emergency_access: float = 0.5,
    time_of_day: Optional[str] = None,
    hour: Optional[int] = None,
    distance_meters: float = 1000.0,
) -> Dict[str, Any]:
    """
    Calculates comprehensive safety and risk scores for a route candidate.
    """
    # 1. Incident Factor (I): combination of historical and recent incidents normalized by distance
    # 1 incident per 500m is considered notable risk (0.5+), 3+ is high
    distance_km = max(0.2, distance_meters / 1000.0)
    incident_rate = (incident_count * 0.6 + recent_incidents * 1.4) / distance_km
    # Sigmoid-like saturation between 0.0 and 1.0
    incident_factor = min(1.0, max(0.0, (incident_rate * 0.22) * incident_severity_avg))

    # 2. Crowd Safety Risk Factor (C):
    # Desolate/isolated street has high risk (C ~ 0.8-1.0), moderate crowd (C ~ 0.2-0.4)
    # crowd_density passed in is 0.0 (empty) to 1.0 (busy)
    crowd_density = min(1.0, max(0.0, crowd_density))
    crowd_risk = 1.0 - (0.85 * crowd_density + 0.15)

    # 3. Time factor (T)
    time_factor = compute_time_factor(time_of_day, hour)

    # 4. Emergency access factor (E)
    emergency_access = min(1.0, max(0.0, emergency_access))

    # 5. Lighting factor (L)
    lighting_level = min(1.0, max(0.0, lighting_level))

    # Weighted calculation
    # Weights sum to 1.0
    # W_I = 0.35, W_C = 0.25, W_T = 0.20, W_E = 0.10, W_L = 0.10
    w_i = 0.35
    w_c = 0.25
    w_t = 0.20
    w_e = 0.10
    w_l = 0.10

    raw_risk = (
        w_i * incident_factor +
        w_c * crowd_risk +
        w_t * time_factor +
        w_e * (1.0 - emergency_access) +
        w_l * (1.0 - lighting_level)
    )

    risk_score = round(max(0.0, min(100.0, raw_risk * 100.0)), 1)
    safety_score = round(max(0.0, min(100.0, 100.0 - risk_score)), 1)

    # Qualitative risk category
    if safety_score >= 75.0:
        risk_level = "LOWER"
    elif safety_score >= 55.0:
        risk_level = "MODERATE"
    elif safety_score >= 38.0:
        risk_level = "ELEVATED"
    else:
        risk_level = "HIGH"

    recommendations = generate_recommendations(
        safety_score=safety_score,
        incident_factor=incident_factor,
        crowd_density=crowd_density,
        lighting_level=lighting_level,
        time_factor=time_factor,
        emergency_access=emergency_access,
    )

    return {
        "risk_score": risk_score,
        "safety_score": safety_score,
        "risk_level": risk_level,
        "factor_breakdown": {
            "incident_factor": round(incident_factor, 2),
            "crowd_risk": round(crowd_risk, 2),
            "time_factor": round(time_factor, 2),
            "emergency_access": round(emergency_access, 2),
            "lighting_level": round(lighting_level, 2),
        },
        "recommendations": recommendations,
    }


def generate_recommendations(
    safety_score: float,
    incident_factor: float,
    crowd_density: float,
    lighting_level: float,
    time_factor: float,
    emergency_access: float,
) -> List[str]:
    """Generates context-aware advisories for commuters."""
    advisories = []

    if safety_score >= 75.0:
        advisories.append("Recommended route: high lighting and verified low incident rate.")
    elif safety_score < 45.0:
        advisories.append("Exercise increased vigilance along this route.")

    if incident_factor > 0.4:
        advisories.append("Recent incidents have been reported in this vicinity.")

    if lighting_level < 0.5:
        advisories.append("Certain sections have reported poor street lighting.")

    if crowd_density < 0.35:
        advisories.append("Route passes through low-pedestrian / secluded corridors.")

    if time_factor >= 0.7:
        advisories.append("Nighttime travel advised on main arterial roads only.")

    if emergency_access >= 0.6:
        advisories.append("Police stations and active emergency facilities accessible nearby.")

    if not advisories:
        advisories.append("Route is currently clear and evaluated as normal.")

    return advisories


def rank_and_select_routes(
    routes: List[Dict[str, Any]],
    time_of_day: Optional[str] = None,
    hour: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """
    Ranks route alternatives considering both safety score and duration/distance.
    Identifies the single best recommended route using multi-criteria cost optimization:
    Cost = (0.65 * RiskScore) + (0.35 * NormalizedDurationPenalty)
    """
    if not routes:
        return []

    assessed_routes = []
    min_duration = min(r.get("durationSeconds", 1) for r in routes)

    for route in routes:
        dist = float(route.get("distanceMeters", 1000))
        dur = float(route.get("durationSeconds", 600))

        # Context features passed from backend if present, or estimated
        incidents = int(route.get("incidentCount", route.get("incident_count", 0)))
        recent = int(route.get("recentIncidents", route.get("recent_incidents", 0)))
        crowd = float(route.get("crowdDensity", route.get("crowd_density", 0.55)))
        lighting = float(route.get("lightingLevel", route.get("lighting_level", 0.70)))
        emergency = float(route.get("emergencyAccess", route.get("emergency_access", 0.60)))

        assessment = calculate_route_risk(
            incident_count=incidents,
            recent_incidents=recent,
            crowd_density=crowd,
            lighting_level=lighting,
            emergency_access=emergency,
            time_of_day=time_of_day,
            hour=hour,
            distance_meters=dist,
        )

        # Duration penalty normalized against the fastest route
        # e.g., if min_duration is 600s, and this route is 720s (20% longer), penalty is 20
        duration_penalty = min(100.0, max(0.0, ((dur - min_duration) / max(1.0, min_duration)) * 100.0))

        # Combined cost: lower is better
        # Safety is prioritized (80%), duration is secondary (20%)
        # Routes with elevated/high risk receive an additional risk penalty
        high_risk_penalty = 30.0 if assessment["risk_score"] >= 50.0 else (15.0 if assessment["risk_score"] >= 35.0 else 0.0)
        combined_cost = (0.80 * assessment["risk_score"]) + (0.20 * duration_penalty) + high_risk_penalty

        assessed_routes.append({
            **route,
            "safetyScore": assessment["safety_score"],
            "riskScore": assessment["risk_score"],
            "riskLevel": assessment["risk_level"],
            "factorBreakdown": assessment["factor_breakdown"],
            "recommendations": assessment["recommendations"],
            "_combinedCost": combined_cost,
        })

    # Sort routes by combined cost ascending (best route first)
    assessed_routes.sort(key=lambda r: r["_combinedCost"])

    # Mark the best route as recommended
    for idx, r in enumerate(assessed_routes):
        r["isRecommended"] = (idx == 0)
        # Remove internal helper key
        r.pop("_combinedCost", None)

    return assessed_routes
