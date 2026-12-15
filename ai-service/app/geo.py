"""Geographic helpers (vectorised with numpy)."""

from __future__ import annotations

import math
from typing import Iterable, List, Sequence, Tuple

import numpy as np

EARTH_RADIUS_M = 6_371_008.8


def haversine_m(lat1, lon1, lat2, lon2):
    """Great-circle distance in metres. Works on scalars or numpy arrays."""
    phi1 = np.radians(lat1)
    phi2 = np.radians(lat2)
    dphi = phi2 - phi1
    dlmb = np.radians(lon2) - np.radians(lon1)
    a = np.sin(dphi / 2.0) ** 2 + np.cos(phi1) * np.cos(phi2) * np.sin(dlmb / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * np.arcsin(np.sqrt(np.clip(a, 0.0, 1.0)))


def distance_matrix_m(lats: np.ndarray, lngs: np.ndarray, rec_lats: np.ndarray, rec_lngs: np.ndarray) -> np.ndarray:
    """(n_points, n_records) distance matrix in metres."""
    return haversine_m(lats[:, None], lngs[:, None], rec_lats[None, :], rec_lngs[None, :])


def valid_coordinate(lat: float, lng: float) -> bool:
    return (
        isinstance(lat, (int, float))
        and isinstance(lng, (int, float))
        and math.isfinite(lat)
        and math.isfinite(lng)
        and -90.0 <= lat <= 90.0
        and -180.0 <= lng <= 180.0
    )


def segment_route(
    coordinates: Sequence[Tuple[float, float]], max_segment_m: float = 100.0
) -> dict:
    """Split a polyline into segments no longer than ``max_segment_m``.

    ``coordinates`` is a sequence of (lat, lng). Returns numpy arrays:
    start (n,2), end (n,2), mid (n,2), length (n,), plus total_length_m.
    Zero-length edges are dropped. A single-point route yields one tiny segment
    so callers can still score the location.
    """
    pts = [(float(a), float(b)) for a, b in coordinates if valid_coordinate(a, b)]
    if not pts:
        raise ValueError("Route has no valid coordinates")
    if len(pts) == 1:
        pts = [pts[0], pts[0]]

    starts: List[Tuple[float, float]] = []
    ends: List[Tuple[float, float]] = []
    lengths: List[float] = []

    for (lat1, lng1), (lat2, lng2) in zip(pts[:-1], pts[1:]):
        edge_len = float(haversine_m(lat1, lng1, lat2, lng2))
        if edge_len < 0.5:
            continue
        pieces = max(1, int(math.ceil(edge_len / max_segment_m)))
        for i in range(pieces):
            t0 = i / pieces
            t1 = (i + 1) / pieces
            starts.append((lat1 + (lat2 - lat1) * t0, lng1 + (lng2 - lng1) * t0))
            ends.append((lat1 + (lat2 - lat1) * t1, lng1 + (lng2 - lng1) * t1))
            lengths.append(edge_len / pieces)

    if not starts:  # all points identical
        starts = [pts[0]]
        ends = [pts[0]]
        lengths = [1.0]

    start = np.array(starts, dtype=float)
    end = np.array(ends, dtype=float)
    length = np.array(lengths, dtype=float)
    return {
        "start": start,
        "end": end,
        "mid": (start + end) / 2.0,
        "length": length,
        "total_length_m": float(length.sum()),
    }


def to_local_xy_m(lats: Iterable[float], lngs: Iterable[float], ref_lat: float) -> np.ndarray:
    """Equirectangular projection to metres (good enough at city scale)."""
    lats = np.asarray(list(lats), dtype=float)
    lngs = np.asarray(list(lngs), dtype=float)
    x = np.radians(lngs) * EARTH_RADIUS_M * math.cos(math.radians(ref_lat))
    y = np.radians(lats) * EARTH_RADIUS_M
    return np.column_stack([x, y])
