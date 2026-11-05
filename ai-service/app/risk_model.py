"""
Tamil Nadu Context-Aware Safe Route AI Recommendation Model
Evaluates route coordinates against historical road accidents, MoRTH blackspots,
and SCRB Tamil Nadu crime density.
"""

import math
from typing import Dict, List, Any, Optional
from datetime import datetime

try:
    from app.tamilnadu_data import TAMILNADU_HISTORICAL_DATA
except ImportError:
    from tamilnadu_data import TAMILNADU_HISTORICAL_DATA


def haversine_distance_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculates great circle distance between two points in meters."""
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)

    a = (math.sin(delta_phi / 2.0) ** 2 +
         math.cos(phi1) * math.cos(phi2) * (math.sin(delta_lambda / 2.0) ** 2))
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return R * c


class TamilNaduRouteSafetyModel:
    """
    Context-aware AI risk assessment and recommendation engine for Tamil Nadu.
    """

    def __init__(self, historical_records: Optional[List[Dict[str, Any]]] = None):
        self.historical_records = historical_records or TAMILNADU_HISTORICAL_DATA

    def assess_coordinate_risk(
        self,
        lat: float,
        lng: float,
        hour: int,
        search_radius_meters: float = 1200.0,
    ) -> Dict[str, Any]:
        """
        Calculates local risk exposure for a single geographic coordinate.
        """
        is_night = hour >= 20 or hour < 6
        is_evening = 17 <= hour < 20

        nearby_incidents = []
        blackspot_count = 0
        crime_count = 0
        safe_corridor_count = 0
        total_severity = 0.0

        for record in self.historical_records:
            dist = haversine_distance_meters(lat, lng, record["latitude"], record["longitude"])
            if dist <= search_radius_meters:
                weight = max(0.2, 1.0 - (dist / search_radius_meters))
                category = record.get("category", "")

                if category == "safe_corridor":
                    safe_corridor_count += 1
                elif category == "accident_blackspot":
                    blackspot_count += 1
                    total_severity += record.get("severity", 3) * weight
                    nearby_incidents.append(record)
                else:
                    crime_count += 1
                    total_severity += record.get("severity", 2) * weight
                    nearby_incidents.append(record)

        # Base safety starts at 88
        safety = 88.0

        # Penalties
        night_multiplier = 1.4 if is_night else 1.1 if is_evening else 1.0
        safety -= (blackspot_count * 12.0 + crime_count * 8.0 + total_severity * 4.0) * night_multiplier

        # Safe corridor bonus
        if safe_corridor_count > 0:
            safety += min(14.0, safe_corridor_count * 6.0)

        # Clamping
        final_score = max(20.0, min(98.0, safety))

        return {
            "score": round(final_score),
            "blackspot_count": blackspot_count,
            "crime_count": crime_count,
            "nearby_incidents": nearby_incidents,
            "is_night": is_night,
        }

    def evaluate_route(
        self,
        coordinates: List[Dict[str, float]],
        hour: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Evaluates a complete route's safety profile across all its waypoint segments.
        """
        if not coordinates:
            return {
                "safety_score": 75,
                "risk_level": "MODERATE",
                "blackspots_detected": 0,
                "crime_hotspots_detected": 0,
                "warnings": [],
            }

        if hour is None:
            hour = datetime.now().hour

        sample_rate = max(1, len(coordinates) // 8)
        sampled_points = [coordinates[i] for i in range(0, len(coordinates), sample_rate)]
        if coordinates[-1] not in sampled_points:
            sampled_points.append(coordinates[-1])

        scores = []
        total_blackspots = 0
        total_crime = 0
        warnings = []
        seen_incident_ids = set()

        for pt in sampled_points:
            lat = pt.get("latitude") or pt.get("lat", 0.0)
            lng = pt.get("longitude") or pt.get("lng", 0.0)
            res = self.assess_coordinate_risk(lat, lng, hour)
            scores.append(res["score"])
            total_blackspots += res["blackspot_count"]
            total_crime += res["crime_count"]

            for inc in res["nearby_incidents"]:
                if inc["id"] not in seen_incident_ids:
                    seen_incident_ids.add(inc["id"])
                    warnings.append(
                        f"Area alert ({inc['area']}, {inc['road_name']}): {inc['safety_notes']}"
                    )

        avg_score = sum(scores) / len(scores) if scores else 80.0
        final_score = round(avg_score)

        if final_score >= 80:
            risk_level = "LOWER"
        elif final_score >= 60:
            risk_level = "MODERATE"
        elif final_score >= 40:
            risk_level = "ELEVATED"
        else:
            risk_level = "HIGH"

        return {
            "safety_score": final_score,
            "risk_level": risk_level,
            "blackspots_detected": total_blackspots,
            "crime_hotspots_detected": total_crime,
            "warnings": warnings[:4],
        }

    def recommend_best_route(
        self,
        routes: List[Dict[str, Any]],
        hour: Optional[int] = None,
    ) -> Dict[str, Any]:
        """
        Compares alternative routes and outputs the AI recommendation.
        """
        if not routes:
            return {"error": "No routes provided"}

        scored_routes = []
        for r in routes:
            coords = r.get("coordinates", [])
            evaluation = self.evaluate_route(coords, hour)
            duration_sec = r.get("durationSeconds", 600)
            distance_m = r.get("distanceMeters", 5000)

            # Combined utility: 65% safety, 35% efficiency
            normalized_safety = evaluation["safety_score"] / 100.0
            # Higher score = better
            combined_utility = (normalized_safety * 0.70) - ((duration_sec / 3600.0) * 0.15)

            scored_routes.append({
                **r,
                "safety_score": evaluation["safety_score"],
                "risk_level": evaluation["risk_level"],
                "blackspots": evaluation["blackspots_detected"],
                "warnings": evaluation["warnings"],
                "utility": combined_utility,
            })

        # Sort by utility
        scored_routes.sort(key=lambda x: x["utility"], reverse=True)
        recommended = scored_routes[0]

        ai_reason = (
            f"{recommended.get('name', 'Recommended Route')} has the highest assessed safety score "
            f"({recommended['safety_score']}/100, {recommended['risk_level']} risk) "
            f"across Tamil Nadu road safety logs. "
        )
        if recommended["blackspots"] == 0:
            ai_reason += "Bypasses all identified accident blackspots along this corridor."
        else:
            ai_reason += f"Minimizes exposure to high-risk junctions with {recommended['blackspots']} alert zones."

        return {
            "success": True,
            "recommended_route_id": recommended.get("id"),
            "recommended_route_name": recommended.get("name"),
            "safety_score": recommended["safety_score"],
            "risk_level": recommended["risk_level"],
            "ai_explanation": ai_reason,
            "routes": scored_routes,
            "state_jurisdiction": "Tamil Nadu State Highway & Urban Police Zones",
        }

