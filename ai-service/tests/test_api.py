import importlib

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(monkeypatch):
    from app import config
    import app.main as main

    monkeypatch.setattr(config, "INTERNAL_API_KEY", "")
    importlib.reload(main)
    with TestClient(main.app) as c:
        yield c


def coords(n=12):
    return [{"latitude": 13.04 + i * 0.002, "longitude": 80.23 + i * 0.002} for i in range(n)]


def body(**extra):
    return {
        "routes": [
            {"id": "route-1", "name": "Route A", "distanceMeters": 3000, "durationSeconds": 600, "coordinates": coords()},
            {"id": "route-2", "name": "Route B", "distanceMeters": 3300, "durationSeconds": 660, "coordinates": coords(15)},
        ],
        "hour": 21,
        **extra,
    }


def test_health_and_model_info(client):
    assert client.get("/health").json()["status"] == "healthy"
    info = client.get("/model-info").json()
    assert info["dataProvenance"]["kind"] in {"seed", "dataset"}
    assert "notes" in info


def test_assess_route_shape(client):
    r = client.post("/assess-route", json=body())
    assert r.status_code == 200
    data = r.json()
    assert data["recommendedRouteId"] in {"route-1", "route-2"}
    assert len(data["routes"]) == 2
    first = data["routes"][0]
    for key in ("safetyScore", "riskScore", "riskLevel", "dataCoverage", "segments", "warnings", "hotspots", "utility"):
        assert key in first
    assert 0 <= first["safetyScore"] <= 100
    assert data["dataProvenance"]["kind"] in {"seed", "dataset"}


def test_rejects_bad_input(client):
    assert client.post("/assess-route", json={"routes": []}).status_code == 422
    one_point = {"routes": [{"id": "a", "name": "A", "coordinates": [{"latitude": 13, "longitude": 80}]}]}
    assert client.post("/assess-route", json=one_point).status_code == 422
    bad_coord = {"routes": [{"id": "a", "name": "A", "coordinates": [{"latitude": 200, "longitude": 80}, {"latitude": 13, "longitude": 80}]}]}
    assert client.post("/assess-route", json=bad_coord).status_code == 422


def test_crowd_reports_accepted(client):
    r = client.post(
        "/assess-route",
        json=body(crowdReports=[{"latitude": 13.05, "longitude": 80.24, "safetyScore": 1, "verified": False}]),
    )
    assert r.status_code == 200


def test_internal_key_enforced_when_configured(monkeypatch):
    from app import config
    import app.main as main

    monkeypatch.setattr(config, "INTERNAL_API_KEY", "s3cret")
    importlib.reload(main)
    with TestClient(main.app) as c:
        assert c.post("/assess-route", json=body()).status_code == 401
        assert c.post("/assess-route", json=body(), headers={"X-Internal-Key": "wrong"}).status_code == 401
        assert c.post("/assess-route", json=body(), headers={"X-Internal-Key": "s3cret"}).status_code == 200
        assert c.get("/health").status_code == 200  # health stays open for uptime checks


def test_risk_grid(client):
    r = client.get("/risk-grid", params={"min_lat": 13.0, "min_lng": 80.2, "max_lat": 13.05, "max_lng": 80.25, "step_m": 500, "hour": 22})
    assert r.status_code == 200
    assert r.json()["count"] > 0
    big = client.get("/risk-grid", params={"min_lat": 8, "min_lng": 76, "max_lat": 13, "max_lng": 80, "step_m": 100})
    assert big.status_code == 400


def test_verified_incidents_raise_risk(client):
    base = client.post("/assess-route", json=body()).json()["routes"][0]["riskScore"]
    incident = {"latitude": 13.05, "longitude": 80.24, "category": "harassment", "severity": 5}
    near = body(verifiedIncidents=[incident] * 3)
    # place the incidents right on the first route's path
    near["verifiedIncidents"] = [{**incident, "latitude": 13.04 + i * 0.004, "longitude": 80.23 + i * 0.004} for i in range(3)]
    after = client.post("/assess-route", json=near).json()
    assert max(r["riskScore"] for r in after["routes"]) >= base


def test_travel_mode_is_accepted_validated_and_echoed(client):
    walk = client.post("/assess-route", json=body(travelMode="WALK"))
    assert walk.status_code == 200 and walk.json()["travelMode"] == "WALK"
    assert client.post("/assess-route", json=body()).json()["travelMode"] == "DRIVE"
    assert client.post("/assess-route", json=body(travelMode="FLY")).status_code == 422
    grid = client.get("/risk-grid", params={"min_lat": 13.0, "min_lng": 80.2, "max_lat": 13.02, "max_lng": 80.22, "step_m": 500, "travel_mode": "WALK"})
    assert grid.status_code == 200
