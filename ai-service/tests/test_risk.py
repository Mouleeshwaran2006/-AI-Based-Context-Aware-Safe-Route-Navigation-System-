"""
Unit tests for Tamil Nadu Route Safety AI Model
"""

from app.risk_model import TamilNaduRouteSafetyModel, haversine_distance_meters
from app.tamilnadu_data import TAMILNADU_HISTORICAL_DATA


def test_haversine_distance():
    # Distance between Chennai Central and T Nagar (~6.5 km)
    dist = haversine_distance_meters(13.0827, 80.2707, 13.0405, 80.2337)
    assert 5500 < dist < 7500


def test_tamilnadu_dataset_not_empty():
    assert len(TAMILNADU_HISTORICAL_DATA) >= 15
    for r in TAMILNADU_HISTORICAL_DATA:
        assert "latitude" in r
        assert "longitude" in r
        assert "district" in r
        assert "road_name" in r


def test_model_evaluation():
    model = TamilNaduRouteSafetyModel()
    # Route through Chennai
    test_route = [
        {"latitude": 13.0827, "longitude": 80.2707},
        {"latitude": 13.0650, "longitude": 80.2580},
        {"latitude": 13.0400, "longitude": 80.2500},
    ]
    res = model.evaluate_route(test_route, hour=14)
    assert "safety_score" in res
    assert 20 <= res["safety_score"] <= 100
    assert res["risk_level"] in ["LOWER", "MODERATE", "ELEVATED", "HIGH"]


def test_model_recommendation():
    model = TamilNaduRouteSafetyModel()
    routes = [
        {
            "id": "route-a",
            "name": "Route A (Arterial)",
            "distanceMeters": 4000,
            "durationSeconds": 500,
            "coordinates": [
                {"latitude": 13.0560, "longitude": 80.2544},  # Mount road safe corridor
                {"latitude": 13.0400, "longitude": 80.2500},
            ],
        },
        {
            "id": "route-b",
            "name": "Route B (Service Road)",
            "distanceMeters": 4200,
            "durationSeconds": 550,
            "coordinates": [
                {"latitude": 13.1128, "longitude": 80.2974},  # Unlit Royapuram port lane
                {"latitude": 13.0400, "longitude": 80.2500},
            ],
        },
    ]
    rec = model.recommend_best_route(routes, hour=22)
    assert rec["success"] is True
    assert rec["recommended_route_id"] == "route-a"
    assert "Route A" in rec["ai_explanation"]

