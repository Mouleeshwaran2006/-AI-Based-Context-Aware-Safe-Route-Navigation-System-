import json
from pathlib import Path

import numpy as np

from app.data_loader import normalise_record
from app.facilities import FacilitySet, load_facilities
from app.features import FEATURE_NAMES, compute_point_features
from app.risk_model import IncidentSet, RuleBasedRiskModel, assess_route
from training.fetch_facilities import build_query, import_kml, parse_overpass

START = (13.0600, 80.2500)
END = (13.0600, 80.2800)


def route():
    n = 30
    coords = [{"latitude": START[0], "longitude": START[1] + (END[1] - START[1]) * i / n} for i in range(n + 1)]
    return {"id": "r", "name": "R", "durationSeconds": 600, "distanceMeters": 3000, "coordinates": coords}


def base_incidents():
    rec = normalise_record(
        {"id": "i1", "latitude": 13.0601, "longitude": 80.2650, "category": "harassment", "severity": 4, "hour": 22}, 0, "test"
    )
    return IncidentSet.from_records([rec])


def facilities(*items):
    return FacilitySet.from_records(
        [{"id": f"f{i}", "type": t, "latitude": la, "longitude": lo} for i, (t, la, lo) in enumerate(items)]
    )


def test_police_station_near_the_incident_lowers_risk_and_is_reported():
    without = assess_route(RuleBasedRiskModel(base_incidents()), route(), 22)
    with_police = assess_route(
        RuleBasedRiskModel(base_incidents(), facilities=facilities(("police", 13.0605, 80.2655))), route(), 22
    )
    assert with_police["riskScore"] < without["riskScore"]
    assert with_police["nearestPoliceMeters"] < 200
    assert with_police["policeStationsNearRoute"] == 1
    assert "nearestPoliceMeters" not in without  # no facility data -> nothing is claimed


def test_police_helps_more_than_a_hospital_and_far_facilities_do_nothing():
    inc = base_incidents()
    police = assess_route(RuleBasedRiskModel(inc, facilities=facilities(("police", 13.0605, 80.2655))), route(), 22)["riskScore"]
    hospital = assess_route(RuleBasedRiskModel(inc, facilities=facilities(("hospital", 13.0605, 80.2655))), route(), 22)["riskScore"]
    far = assess_route(RuleBasedRiskModel(inc, facilities=facilities(("police", 12.0, 79.0))), route(), 22)["riskScore"]
    base = assess_route(RuleBasedRiskModel(inc), route(), 22)["riskScore"]
    assert police < hospital < base
    assert far == base


def test_facilities_do_not_create_data_coverage():
    empty_model = RuleBasedRiskModel(IncidentSet.empty(), facilities=facilities(("police", 13.0605, 80.2655)))
    out = assess_route(empty_model, route(), 14)
    assert out["dataCoverage"] == 0.0
    assert any("Limited data" in w for w in out["warnings"])


def test_loader_ignores_bad_records_and_missing_file(tmp_path):
    assert load_facilities(tmp_path / "nope.json").size == 0
    p = tmp_path / "f.json"
    p.write_text(json.dumps({"facilities": [
        {"id": "a", "type": "police", "latitude": 13.0, "longitude": 80.0},
        {"id": "b", "type": "bank", "latitude": 13.0, "longitude": 80.0},
        {"id": "c", "type": "hospital", "latitude": 999, "longitude": 80.0},
        {"id": "d", "type": "hospital", "latitude": 13.1, "longitude": 80.1},
    ]}))
    fs = load_facilities(p)
    assert fs.size == 2 and fs.is_police.tolist() == [True, False]
    p.write_text("{not json")
    assert load_facilities(p).size == 0


def test_ml_features_include_facility_distances():
    fs = facilities(("police", 13.0, 80.0), ("hospital", 13.0, 80.01))
    X = compute_point_features([13.0], [80.0], 22, base_incidents(), None, fs)
    assert X[0, FEATURE_NAMES.index("nearest_police_m")] < 5
    assert 900 < X[0, FEATURE_NAMES.index("nearest_hospital_m")] < 1200
    none = compute_point_features([13.0], [80.0], 22, base_incidents(), None, None)
    assert none[0, FEATURE_NAMES.index("nearest_police_m")] == 3000


def test_overpass_parsing_and_query():
    payload = {"elements": [
        {"type": "node", "id": 1, "lat": 13.01, "lon": 80.2, "tags": {"amenity": "police", "name": "T Nagar PS"}},
        {"type": "way", "id": 2, "center": {"lat": 13.02, "lon": 80.21}, "tags": {"amenity": "hospital"}},
        {"type": "node", "id": 1, "lat": 13.01, "lon": 80.2, "tags": {"amenity": "police"}},   # duplicate
        {"type": "node", "id": 3, "lat": 13.03, "lon": 80.22, "tags": {"amenity": "cafe"}},    # not wanted
        {"type": "way", "id": 4, "tags": {"amenity": "police"}},                                # no coordinates
    ]}
    recs = parse_overpass(payload)
    assert [r["type"] for r in recs] == ["police", "hospital"]
    assert recs[0]["name"] == "T Nagar PS" and recs[1]["latitude"] == 13.02
    q = build_query((12.9, 80.1, 13.2, 80.35))
    assert "12.9,80.1,13.2,80.35" in q and '"amenity"="police"' in q and "out center" in q


def test_kml_import(tmp_path):
    kml = tmp_path / "stations.kml"
    kml.write_text(
        """<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
        <Placemark><name>Central Station</name><Point><coordinates>80.2707,13.0827,0</coordinates></Point></Placemark>
        <Placemark><name>Dup</name><Point><coordinates>80.2707,13.0827,0</coordinates></Point></Placemark>
        </Document></kml>""",
        encoding="utf-8",
    )
    records = import_kml(kml, "police")
    assert len(records) == 1
    assert records[0]["name"] == "Central Station"
    assert records[0]["latitude"] == 13.0827
    assert records[0]["longitude"] == 80.2707
