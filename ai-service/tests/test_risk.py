import pytest
import sys
import os

# Add parent directory
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from risk_model import calculate_route_risk, compute_time_factor, rank_and_select_routes


def test_time_factor_day_vs_night():
    day_factor = compute_time_factor("day", hour=14)
    night_factor = compute_time_factor("night", hour=1)

    assert day_factor < night_factor
    assert day_factor <= 0.2
    assert night_factor >= 0.85


def test_low_risk_route_scores_high_safety():
    # Route with 0 incidents, good lighting, good crowd, good emergency access in daytime
    result = calculate_route_risk(
        incident_count=0,
        recent_incidents=0,
        crowd_density=0.8,
        lighting_level=0.9,
        emergency_access=0.9,
        time_of_day="day",
        hour=12,
        distance_meters=2000,
    )

    assert result["safety_score"] >= 75.0
    assert result["risk_level"] == "LOWER"
    assert result["risk_score"] <= 25.0
    assert len(result["recommendations"]) > 0


def test_high_risk_route_scores_lower_safety():
    # Route with multiple incidents, dark, deserted, middle of the night
    result = calculate_route_risk(
        incident_count=5,
        recent_incidents=3,
        crowd_density=0.1,
        lighting_level=0.2,
        emergency_access=0.1,
        time_of_day="night",
        hour=2,
        distance_meters=1500,
    )

    assert result["safety_score"] < 45.0
    assert result["risk_level"] in ["ELEVATED", "HIGH"]
    assert result["risk_score"] > 55.0


def test_route_ranking_prioritizes_safety():
    routes = [
        {
            "id": "route-a",
            "name": "Route A (Short but dangerous)",
            "distanceMeters": 1500,
            "durationSeconds": 300,
            "incidentCount": 4,
            "lightingLevel": 0.3,
            "crowdDensity": 0.2,
        },
        {
            "id": "route-b",
            "name": "Route B (Well-lit arterial road)",
            "distanceMeters": 2100,
            "durationSeconds": 450,
            "incidentCount": 0,
            "lightingLevel": 0.9,
            "crowdDensity": 0.8,
        },
    ]

    ranked = rank_and_select_routes(routes, time_of_day="night", hour=23)

    assert len(ranked) == 2
    # Route B should have a higher safety score and be recommended over the dangerous shortcut
    assert ranked[0]["id"] == "route-b"
    assert ranked[0]["isRecommended"] is True
    assert ranked[0]["safetyScore"] > ranked[1]["safetyScore"]


def test_fastapi_endpoints():
    from starlette.testclient import TestClient
    from app.main import app

    client = TestClient(app)

    # Health check
    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "ok"

    # Assess route
    route_res = client.post("/assess-route", json={
        "id": "route-test",
        "name": "Route Test",
        "distanceMeters": 2000,
        "durationSeconds": 600,
        "incidentCount": 1,
        "crowdDensity": 0.7,
        "lightingLevel": 0.8,
        "timeOfDay": "day"
    })
    assert route_res.status_code == 200
    data = route_res.json()
    assert "safetyScore" in data
    assert "riskLevel" in data
    assert "factorBreakdown" in data
    assert data["safetyScore"] > 0

    # Batch routes
    batch_res = client.post("/assess-routes", json={
        "routes": [
            {"id": "r1", "name": "R1", "distanceMeters": 1000, "durationSeconds": 400},
            {"id": "r2", "name": "R2", "distanceMeters": 1500, "durationSeconds": 600}
        ],
        "timeOfDay": "night"
    })
    assert batch_res.status_code == 200
    batch_data = batch_res.json()
    assert batch_data["success"] is True
    assert len(batch_data["routes"]) == 2
    assert batch_data["recommendedRouteId"] is not None

