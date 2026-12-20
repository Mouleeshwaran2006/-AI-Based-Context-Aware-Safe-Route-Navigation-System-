import numpy as np
import pytest

from app.data_loader import load_incidents, normalise_record
from app.risk_model import (
    IncidentSet,
    RuleBasedRiskModel,
    aggregate_route_risk,
    assess_route,
    assess_routes,
    choose_best_route,
    crowd_reports_to_incidents,
)

# Two points ~3 km apart in Chennai; synthetic test incident sits mid-way on route "bad".
START = (13.0600, 80.2500)
END = (13.0600, 80.2800)


def straight(lat_offset=0.0):
    n = 30
    return [
        {"latitude": START[0] + lat_offset, "longitude": START[1] + (END[1] - START[1]) * i / n}
        for i in range(n + 1)
    ]


def rec(i, lat, lng, category="harassment", severity=4, hour=22):
    return normalise_record(
        {"id": f"t{i}", "latitude": lat, "longitude": lng, "category": category, "severity": severity, "hour": hour},
        i,
        "test",
    )


@pytest.fixture
def model():
    # One severe incident on the "bad" route; "good" route runs 1.5 km north with a safe corridor.
    records = [
        rec(1, 13.0600, 80.2650, "harassment", 5),
        rec(2, 13.0602, 80.2652, "assault", 5),
        rec(3, 13.0750, 80.2650, "safe_corridor", 1),
        rec(4, 13.0752, 80.2550, "safe_corridor", 1),
    ]
    return RuleBasedRiskModel(IncidentSet.from_records(records))


def route(rid, lat_offset, duration):
    return {"id": rid, "name": f"Route {rid}", "distanceMeters": 3000, "durationSeconds": duration, "coordinates": straight(lat_offset)}


def test_route_through_incidents_is_riskier_than_route_away_from_them(model):
    bad = assess_route(model, route("bad", 0.0, 600), hour=22)
    good = assess_route(model, route("good", 0.015, 600), hour=22)
    assert bad["riskScore"] > good["riskScore"]
    assert bad["highRiskExposureMeters"] > 0
    assert good["highRiskExposureMeters"] == 0


def test_night_is_riskier_than_midday(model):
    r = route("bad", 0.0, 600)
    night = assess_route(model, r, hour=23)
    day = assess_route(model, r, hour=13)
    assert night["riskScore"] > day["riskScore"]


def test_single_risky_stretch_is_not_averaged_away():
    seg_len = np.full(21, 100.0)
    mostly_mild = np.array([0.1] * 20 + [0.9])
    uniform_with_same_mean = np.full(21, mostly_mild.mean())
    a = aggregate_route_risk(mostly_mild, seg_len)["route_risk"]
    b = aggregate_route_risk(uniform_with_same_mean, seg_len)["route_risk"]
    assert a > b


def test_unknown_area_is_flagged_not_called_safe(model):
    far = [{"latitude": 9.9252 + i * 0.0005, "longitude": 78.1198} for i in range(20)]  # Madurai, no data
    out = assess_route(model, {"id": "x", "name": "Far", "durationSeconds": 300, "coordinates": far}, hour=14)
    assert out["dataCoverage"] == 0.0
    assert any("Limited data" in w for w in out["warnings"])
    assert out["safetyScore"] < 95  # neutral prior, not a perfect score


def test_recommendation_prefers_safer_route_when_detour_is_reasonable(model):
    result = assess_routes(model, [route("bad", 0.0, 600), route("good", 0.015, 660)], hour=22)
    assert result["recommendedRouteId"] == "good"
    assert result["routes"][0]["id"] == "good"
    assert "safer" in result["aiExplanation"] or "lowest" in result["aiExplanation"]


def test_absurd_detour_is_rejected():
    assessed = [
        {"id": "fast", "name": "Fast", "riskScore": 40, "durationSeconds": 600},
        {"id": "slow", "name": "Slow", "riskScore": 5, "durationSeconds": 3000},
    ]
    assert choose_best_route(assessed)["id"] == "fast"


def test_modest_detour_is_accepted_for_big_safety_gain():
    assessed = [
        {"id": "fast", "name": "Fast", "riskScore": 60, "durationSeconds": 600},
        {"id": "safer", "name": "Safer", "riskScore": 20, "durationSeconds": 720},
    ]
    assert choose_best_route(assessed)["id"] == "safer"


def test_crowd_reports_raise_risk_but_positive_reports_do_not(model):
    r = route("good", 0.015, 600)
    base = assess_route(model, r, hour=22)["riskScore"]

    unsafe = crowd_reports_to_incidents(
        [{"latitude": 13.0750, "longitude": 80.2650, "safetyScore": 1, "verified": True}]
    )
    with_unsafe = assess_route(model.with_extra(unsafe), r, hour=22)["riskScore"]
    assert with_unsafe > base

    positive = crowd_reports_to_incidents([{"latitude": 13.0750, "longitude": 80.2650, "safetyScore": 5}])
    assert positive.size == 0


def test_segments_cover_route_for_display(model):
    out = assess_route(model, route("bad", 0.0, 600), hour=22)
    assert 1 <= len(out["segments"]) <= 40
    assert all(seg["riskLevel"] in {"LOWER", "MODERATE", "ELEVATED", "HIGH"} for seg in out["segments"])
    assert out["segmentCount"] >= 25


def test_seed_data_loads_and_is_marked_unverified():
    records, prov = load_incidents(path="/nonexistent/file.csv")
    assert len(records) >= 15
    assert prov["kind"] == "seed" and prov["verified"] is False


def test_csv_dataset_is_preferred_and_bad_rows_dropped(tmp_path):
    p = tmp_path / "incidents.csv"
    p.write_text(
        "latitude,longitude,category,severity,timestamp\n"
        "13.05,80.25,harassment,4,2025-01-02 21:30:00\n"
        "999,80.25,harassment,4,2025-01-02 21:30:00\n"
        "abc,80.25,theft,2,2025-01-03 10:00:00\n"
        "13.06,80.26,theft,,2025-02-03 10:00:00\n",
        encoding="utf-8",
    )
    records, prov = load_incidents(path=p)
    assert prov["kind"] == "dataset" and prov["records"] == 2 and prov["droppedRows"] == 2
    assert records[0]["hour"] == 21 and records[0]["time_slot"] == "night"
    assert records[1]["severity"] == 2  # filled from category default


def test_walking_weights_lighting_and_night_more_than_driving():
    records = [
        rec(1, 13.0600, 80.2650, "poor_lighting", 4, hour=22),
        rec(2, 13.0601, 80.2652, "isolated_stretch", 4, hour=22),
    ]
    m = RuleBasedRiskModel(IncidentSet.from_records(records))
    r = {"id": "x", "name": "X", "durationSeconds": 600, "coordinates": straight(0.0)}
    drive = assess_route(m, r, hour=23, mode="DRIVE")
    walk = assess_route(m, r, hour=23, mode="WALK")
    assert walk["riskScore"] > drive["riskScore"]


def test_walking_discounts_vehicle_crash_blackspots():
    m = RuleBasedRiskModel(IncidentSet.from_records([rec(1, 13.0600, 80.2650, "accident_blackspot", 4, hour=14)]))
    r = {"id": "x", "name": "X", "durationSeconds": 600, "coordinates": straight(0.0)}
    assert assess_route(m, r, hour=14, mode="WALK")["riskScore"] <= assess_route(m, r, hour=14, mode="DRIVE")["riskScore"]


def test_driving_is_the_default_mode_and_unchanged(model):
    r = route("bad", 0.0, 600)
    assert assess_route(model, r, hour=22)["riskScore"] == assess_route(model, r, hour=22, mode="DRIVE")["riskScore"]


def test_approximate_locations_spread_wider_and_cannot_out_shout_precise_ones():
    precise = normalise_record({"id": "p", "latitude": 13.0600, "longitude": 80.2650, "category": "harassment", "severity": 5, "hour": 22, "precision_m": 100}, 0, "t")
    vague = normalise_record({"id": "v", "latitude": 13.0600, "longitude": 80.2650, "category": "harassment", "severity": 5, "hour": 22, "precision_m": 1500}, 0, "t")
    mp = RuleBasedRiskModel(IncidentSet.from_records([precise]))
    mv = RuleBasedRiskModel(IncidentSet.from_records([vague]))
    at_spot = np.array([13.0600]), np.array([80.2650])
    far = np.array([13.0600]), np.array([80.2650 + 0.012])  # ~1.3 km east

    assert mp.score_points(*at_spot, 22.0)["risk"][0] > mv.score_points(*at_spot, 22.0)["risk"][0]
    assert mv.score_points(*far, 22.0)["risk"][0] > mp.score_points(*far, 22.0)["risk"][0]
    # the vague report still counts as "data here" 2 km away, the precise one does not
    assert mv.score_points(np.array([13.0600]), np.array([80.2650 + 0.018]), 22.0)["has_data"][0]
    assert not mp.score_points(np.array([13.0600]), np.array([80.2650 + 0.018]), 22.0)["has_data"][0]


def test_vague_incident_warning_says_the_location_is_approximate():
    vague = normalise_record({"id": "v", "latitude": 13.0600, "longitude": 80.2650, "category": "harassment", "severity": 5, "hour": 22, "precision_m": 1200, "area": "Koyambedu"}, 0, "t")
    out = assess_route(RuleBasedRiskModel(IncidentSet.from_records([vague])), {"id": "r", "name": "R", "durationSeconds": 600, "coordinates": straight(0.004)}, 22)
    assert any("approximate" in w for w in out["warnings"])


def test_default_precision_is_unchanged_for_existing_data(model):
    assert float(model.incidents.sigma.min()) == float(model.incidents.sigma.max())
