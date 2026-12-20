"""Shared feature maths used by the rule-based model, the ML scorer and training."""

from __future__ import annotations

from typing import Dict

import numpy as np

# How much each category contributes to *personal safety* risk for a woman travelling
# alone. Road-safety categories count, but less than crimes against people.
CATEGORY_WEIGHTS: Dict[str, float] = {
    "assault": 1.0,
    "harassment": 1.0,
    "chain_snatching": 0.9,
    "isolated_stretch": 0.85,
    "crowded_theft": 0.6,
    "theft": 0.6,
    "poor_lighting": 0.8,
    "suspicious_activity": 0.7,
    "unsafe_area": 0.8,
    "crowd_report": 0.8,
    "accident_blackspot": 0.55,
    "pedestrian_hazard": 0.5,
    "waterlogging_hazard": 0.35,
    "other": 0.5,
}
SAFE_CATEGORY = "safe_corridor"

TRAVEL_MODES = ("DRIVE", "WALK")

# A pedestrian is exposed to different hazards than someone in a vehicle: poor lighting, isolated
# stretches and pedestrian hazards matter more; vehicle crash blackspots matter less.
WALK_CATEGORY_MULTIPLIER: Dict[str, float] = {
    "poor_lighting": 1.30,
    "isolated_stretch": 1.25,
    "pedestrian_hazard": 1.50,
    "waterlogging_hazard": 1.40,
    "harassment": 1.10,
    "chain_snatching": 1.10,
    "accident_blackspot": 0.85,
}
NIGHT_AMPLIFIER = {"DRIVE": 0.5, "WALK": 0.7}


def category_weight(category: str) -> float:
    return CATEGORY_WEIGHTS.get(category, CATEGORY_WEIGHTS["other"])


def circular_hour_distance(hour: float, other_hours: np.ndarray) -> np.ndarray:
    d = np.abs(other_hours - hour) % 24.0
    return np.minimum(d, 24.0 - d)


def time_relevance(hour: float, slot_hours: np.ndarray) -> np.ndarray:
    """1.0 when the incident happened around the travel hour, down to 0.4 far away.
    Incidents with unknown time (NaN) get a neutral 0.8."""
    out = np.full(slot_hours.shape, 0.8, dtype=float)
    known = ~np.isnan(slot_hours)
    if known.any():
        d = circular_hour_distance(hour, slot_hours[known])
        out[known] = 0.4 + 0.6 * np.clip(1.0 - d / 6.0, 0.0, 1.0)
    return out


def night_factor(hour: float) -> float:
    """1 at night, 0.5 around dusk/dawn, 0 in daytime."""
    h = hour % 24
    if h >= 20 or h < 5:
        return 1.0
    if 17 <= h < 20 or 5 <= h < 6:
        return 0.5
    return 0.0


def gaussian_kernel(distance_m: np.ndarray, sigma_m: float) -> np.ndarray:
    return np.exp(-0.5 * (distance_m / sigma_m) ** 2)


def risk_level_from_safety(safety_score: float) -> str:
    """Same thresholds as the mobile app (services/safety.ts)."""
    if safety_score >= 80:
        return "LOWER"
    if safety_score >= 60:
        return "MODERATE"
    if safety_score >= 40:
        return "ELEVATED"
    return "HIGH"


# ----------------------------------------------------------------------------------
# Point features shared by training (training/train_risk_model.py) and inference
# (app/ml_scorer.py). Keeping ONE implementation prevents train/serve skew.
# ----------------------------------------------------------------------------------
FEATURE_NAMES = [
    "n_500m",
    "n_1000m",
    "wsev_500m",
    "wsev_1000m",
    "max_sev_500m",
    "nearest_incident_m",
    "night_fraction_500m",
    "nearest_safe_corridor_m",
    "nearest_hotspot_m",
    "hour_sin",
    "hour_cos",
    "is_night",
    "time_matched_wsev_500m",
    "nearest_police_m",
    "nearest_hospital_m",
]
_CAP_INCIDENT_M = 3000.0
_CAP_HOTSPOT_M = 5000.0


def compute_point_features(lats, lngs, hour, incidents, hotspots=None, facilities=None, block: int = 256) -> np.ndarray:
    """Feature matrix (n_points, len(FEATURE_NAMES)) for points at a given hour.

    ``incidents`` is an ``app.risk_model.IncidentSet`` that has ALREADY been filtered to
    the history window the caller wants (training: only data before the label period).
    """
    from app.geo import distance_matrix_m  # local import avoids cycles

    lats = np.asarray(lats, dtype=float)
    lngs = np.asarray(lngs, dtype=float)
    n = len(lats)
    out = np.zeros((n, len(FEATURE_NAMES)), dtype=float)
    h = float(hour) % 24.0
    out[:, FEATURE_NAMES.index("hour_sin")] = np.sin(2 * np.pi * h / 24.0)
    out[:, FEATURE_NAMES.index("hour_cos")] = np.cos(2 * np.pi * h / 24.0)
    out[:, FEATURE_NAMES.index("is_night")] = 1.0 if night_factor(h) >= 1.0 else 0.0

    hot = hotspots or []
    if hot:
        h_lat = np.array([x["latitude"] for x in hot], dtype=float)
        h_lng = np.array([x["longitude"] for x in hot], dtype=float)
    out[:, FEATURE_NAMES.index("nearest_hotspot_m")] = _CAP_HOTSPOT_M
    out[:, FEATURE_NAMES.index("nearest_incident_m")] = _CAP_INCIDENT_M
    out[:, FEATURE_NAMES.index("nearest_safe_corridor_m")] = _CAP_INCIDENT_M
    out[:, FEATURE_NAMES.index("nearest_police_m")] = _CAP_INCIDENT_M
    out[:, FEATURE_NAMES.index("nearest_hospital_m")] = _CAP_INCIDENT_M
    has_fac = facilities is not None and facilities.size > 0

    if incidents is not None and incidents.size:
        haz = ~incidents.is_safe
        base_w = incidents.base_weight * (incidents.severity / 5.0)
        t_rel = time_relevance(h, incidents.slot_hour)
        night_slot = (~np.isnan(incidents.slot_hour)) & ((incidents.slot_hour >= 20) | (incidents.slot_hour < 5))
        ix = {name: i for i, name in enumerate(FEATURE_NAMES)}

    for start in range(0, n, block):
        sl = slice(start, min(n, start + block))
        if incidents is not None and incidents.size:
            d = distance_matrix_m(lats[sl], lngs[sl], incidents.lat, incidents.lng)
            dh = np.where(haz[None, :], d, np.inf)
            in500 = (d <= 500.0) & haz[None, :]
            in1000 = (d <= 1000.0) & haz[None, :]
            out[sl, ix["n_500m"]] = in500.sum(axis=1)
            out[sl, ix["n_1000m"]] = in1000.sum(axis=1)
            out[sl, ix["wsev_500m"]] = (in500 * base_w[None, :]).sum(axis=1)
            out[sl, ix["wsev_1000m"]] = (in1000 * base_w[None, :]).sum(axis=1)
            sev_near = np.where(in500, incidents.severity[None, :], 0.0)
            out[sl, ix["max_sev_500m"]] = sev_near.max(axis=1) if sev_near.size else 0.0
            nearest = dh.min(axis=1) if dh.size else np.full(sl.stop - sl.start, np.inf)
            out[sl, ix["nearest_incident_m"]] = np.minimum(nearest, _CAP_INCIDENT_M)
            cnt = in500.sum(axis=1)
            night_cnt = (in500 & night_slot[None, :]).sum(axis=1)
            out[sl, ix["night_fraction_500m"]] = np.where(cnt > 0, night_cnt / np.maximum(cnt, 1), 0.0)
            out[sl, ix["time_matched_wsev_500m"]] = (in500 * (base_w * t_rel)[None, :]).sum(axis=1)
            if incidents.is_safe.any():
                ds = np.where(incidents.is_safe[None, :], d, np.inf)
                out[sl, ix["nearest_safe_corridor_m"]] = np.minimum(ds.min(axis=1), _CAP_INCIDENT_M)
        if has_fac:
            dfac = distance_matrix_m(lats[sl], lngs[sl], facilities.lat, facilities.lng)
            if facilities.is_police.any():
                dp = np.where(facilities.is_police[None, :], dfac, np.inf).min(axis=1)
                out[sl, FEATURE_NAMES.index("nearest_police_m")] = np.minimum(dp, _CAP_INCIDENT_M)
            if (~facilities.is_police).any():
                dh2 = np.where(~facilities.is_police[None, :], dfac, np.inf).min(axis=1)
                out[sl, FEATURE_NAMES.index("nearest_hospital_m")] = np.minimum(dh2, _CAP_INCIDENT_M)
        if hot:
            dhot = distance_matrix_m(lats[sl], lngs[sl], h_lat, h_lng)
            out[sl, FEATURE_NAMES.index("nearest_hotspot_m")] = np.minimum(dhot.min(axis=1), _CAP_HOTSPOT_M)
    return out
