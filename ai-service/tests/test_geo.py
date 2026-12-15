import numpy as np
import pytest

from app.geo import haversine_m, segment_route, valid_coordinate


def test_haversine_known_distance():
    # Chennai Central -> T Nagar is roughly 6-7 km
    d = float(haversine_m(13.0827, 80.2707, 13.0405, 80.2337))
    assert 5500 < d < 7500


def test_segments_are_at_most_100m_and_cover_route():
    coords = [(13.0827, 80.2707), (13.0900, 80.2800)]
    segs = segment_route(coords, 100.0)
    assert segs["length"].max() <= 100.0 + 1e-6
    direct = float(haversine_m(*coords[0], *coords[1]))
    assert segs["total_length_m"] == pytest.approx(direct, rel=0.01)
    assert len(segs["length"]) >= int(direct // 100)


def test_segments_ignore_invalid_points_and_duplicates():
    segs = segment_route([(13.0, 80.0), (13.0, 80.0), (999, 999), (13.001, 80.0)])
    assert segs["total_length_m"] > 50


def test_segment_route_rejects_empty():
    with pytest.raises(ValueError):
        segment_route([(999, 999)])


def test_valid_coordinate():
    assert valid_coordinate(13.0, 80.0)
    assert not valid_coordinate(float("nan"), 80.0)
    assert not valid_coordinate(91, 0)
