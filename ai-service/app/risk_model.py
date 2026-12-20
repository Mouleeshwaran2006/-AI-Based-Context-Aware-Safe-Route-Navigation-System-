"""Segment based, context-aware route risk model.

Pipeline (plan sections 4-5):
  1. split every route into ~100 m segments
  2. score each segment from nearby incidents (distance kernel x severity x category
     weight x time-of-day relevance x recency x trust), K-Means hotspots, safe-corridor
     mitigation and a night amplifier
  3. aggregate segment risks WITHOUT relying on a plain average (mean + peak + exposure)
  4. choose a route by risk, with a transparent penalty for long detours

Where no data exists near a segment the risk is a fixed "unknown" prior and the route
is flagged with low data coverage - absence of records is not evidence of safety.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Sequence

import numpy as np

from app import config
from app.features import (
    NIGHT_AMPLIFIER,
    SAFE_CATEGORY,
    WALK_CATEGORY_MULTIPLIER,
    category_weight,
    gaussian_kernel,
    night_factor,
    risk_level_from_safety,
    time_relevance,
)
from app.facilities import FacilitySet
from app.geo import distance_matrix_m, segment_route

BLOCK = 256
HIGH_RISK_THRESHOLD = 0.5


# --------------------------------------------------------------------------- data
@dataclass
class IncidentSet:
    ids: List[str]
    lat: np.ndarray
    lng: np.ndarray
    severity: np.ndarray
    weight: np.ndarray            # category weight * trust * recency (no time-of-day yet)
    slot_hour: np.ndarray         # NaN when unknown
    is_safe: np.ndarray           # bool
    records: List[Dict[str, Any]] = field(default_factory=list)
    base_weight: Optional[np.ndarray] = None  # category weight * trust (no recency); used by ML features
    days: Optional[np.ndarray] = None         # days since 1970-01-01, NaN when unknown
    sigma: Optional[np.ndarray] = None        # location uncertainty (kernel width, metres)

    def __post_init__(self) -> None:
        if self.base_weight is None:
            self.base_weight = self.weight.copy()
        if self.days is None:
            self.days = np.full(len(self.ids), np.nan)
        if self.sigma is None:
            self.sigma = np.full(len(self.ids), config.KERNEL_SIGMA_M)

    @property
    def size(self) -> int:
        return len(self.ids)

    @classmethod
    def empty(cls) -> "IncidentSet":
        z = np.zeros(0)
        return cls([], z, z, z, z, z, np.zeros(0, dtype=bool), [], z, z, z)

    @classmethod
    def from_records(
        cls,
        records: Sequence[Dict[str, Any]],
        half_life_days: float = 730.0,
        reference: Optional[date] = None,
    ) -> "IncidentSet":
        if not records:
            return cls.empty()
        dates = [date.fromisoformat(r["occurred_date"]) for r in records if r.get("occurred_date")]
        ref = reference or (max(dates) if dates else date.today())

        weights, base_weights, slots, safe, days, sigmas = [], [], [], [], [], []
        epoch = date(1970, 1, 1)
        for r in records:
            recency = 1.0
            day = math.nan
            if r.get("occurred_date"):
                d = date.fromisoformat(r["occurred_date"])
                age = max(0, (ref - d).days)
                recency = max(0.3, 0.5 ** (age / half_life_days))
                day = float((d - epoch).days)
            # An incident known only to "somewhere in this area" spreads over a wider kernel, and its
            # weight is scaled down so a vague report cannot out-shout a precise one
            sigma = max(config.KERNEL_SIGMA_M, float(r.get("precision_m") or 0.0))
            base = category_weight(r["category"]) * float(r.get("trust", 1.0)) * (config.KERNEL_SIGMA_M / sigma)
            sigmas.append(sigma)
            base_weights.append(base)
            weights.append(base * recency)
            days.append(day)
            slots.append(_slot_hour(r))
            safe.append(r["category"] == SAFE_CATEGORY)

        return cls(
            ids=[r["id"] for r in records],
            lat=np.array([r["latitude"] for r in records], dtype=float),
            lng=np.array([r["longitude"] for r in records], dtype=float),
            severity=np.array([r["severity"] for r in records], dtype=float),
            weight=np.array(weights, dtype=float),
            slot_hour=np.array(slots, dtype=float),
            is_safe=np.array(safe, dtype=bool),
            records=list(records),
            base_weight=np.array(base_weights, dtype=float),
            days=np.array(days, dtype=float),
            sigma=np.array(sigmas, dtype=float),
        )

    def subset(self, mask: np.ndarray) -> "IncidentSet":
        idx = np.where(mask)[0]
        return IncidentSet(
            ids=[self.ids[i] for i in idx],
            lat=self.lat[idx],
            lng=self.lng[idx],
            severity=self.severity[idx],
            weight=self.weight[idx],
            slot_hour=self.slot_hour[idx],
            is_safe=self.is_safe[idx],
            records=[self.records[i] for i in idx] if self.records else [],
            base_weight=self.base_weight[idx],
            days=self.days[idx],
            sigma=self.sigma[idx],
        )

    def concat(self, other: "IncidentSet") -> "IncidentSet":
        if other.size == 0:
            return self
        if self.size == 0:
            return other
        return IncidentSet(
            ids=self.ids + other.ids,
            lat=np.concatenate([self.lat, other.lat]),
            lng=np.concatenate([self.lng, other.lng]),
            severity=np.concatenate([self.severity, other.severity]),
            weight=np.concatenate([self.weight, other.weight]),
            slot_hour=np.concatenate([self.slot_hour, other.slot_hour]),
            is_safe=np.concatenate([self.is_safe, other.is_safe]),
            records=self.records + other.records,
            base_weight=np.concatenate([self.base_weight, other.base_weight]),
            days=np.concatenate([self.days, other.days]),
            sigma=np.concatenate([self.sigma, other.sigma]),
        )


def _slot_hour(record: Dict[str, Any]) -> float:
    from app.data_loader import SLOT_CENTER_HOUR

    if record.get("hour") is not None:
        return float(record["hour"])
    slot = record.get("time_slot")
    return float(SLOT_CENTER_HOUR[slot]) if slot in SLOT_CENTER_HOUR else math.nan


def crowd_reports_to_incidents(reports: Sequence[Dict[str, Any]], now: Optional[datetime] = None) -> IncidentSet:
    """Convert user safety ratings into soft, decaying, lower-trust hazards."""
    now = now or datetime.now(timezone.utc)
    records: List[Dict[str, Any]] = []
    for i, rep in enumerate(reports[: config.MAX_CROWD_REPORTS]):
        score = rep.get("safetyScore")
        severity = {1: 5, 2: 4, 3: 2}.get(int(score)) if isinstance(score, (int, float)) else None
        if severity is None:
            continue  # 4-5 star "felt safe" ratings never lower the risk estimate
        age_days = 0.0
        reported = rep.get("reportedAt")
        if reported:
            try:
                when = datetime.fromisoformat(str(reported).replace("Z", "+00:00"))
                if when.tzinfo is None:
                    when = when.replace(tzinfo=timezone.utc)
                age_days = max(0.0, (now - when).total_seconds() / 86400.0)
            except ValueError:
                pass
        trust = 1.0 if rep.get("verified") else 0.5
        trust *= max(0.1, 0.5 ** (age_days / 45.0))
        records.append(
            {
                "id": f"crowd-{i}",
                "latitude": float(rep["latitude"]),
                "longitude": float(rep["longitude"]),
                "category": "crowd_report",
                "severity": severity,
                "hour": rep.get("hour"),
                "time_slot": None,
                "occurred_date": None,
                "trust": trust,
                "area": rep.get("roadName") or "",
                "road_name": rep.get("roadName") or "",
                "incident_type": "Community safety report",
                "safety_notes": "",
            }
        )
    return IncidentSet.from_records(records)


def verified_incidents_to_set(items: Sequence[Dict[str, Any]]) -> IncidentSet:
    """Reviewer-verified user reports behave like dataset incidents (full trust)."""
    from app.data_loader import DEFAULT_SEVERITY, normalise_record

    category_defaults = {"harassment": 4, "poor_lighting": 3, "unsafe_area": 3, "suspicious_activity": 2, "other": 2}
    records: List[Dict[str, Any]] = []
    for i, item in enumerate(items[: config.MAX_CROWD_REPORTS]):
        category = str(item.get("category") or "other").lower()
        rec = normalise_record(
            {
                "id": f"verified-{i}",
                "latitude": item["latitude"],
                "longitude": item["longitude"],
                "category": category,
                "severity": item.get("severity") or category_defaults.get(category, DEFAULT_SEVERITY.get(category, 2)),
                "timestamp": item.get("occurredAt"),
                "incident_type": f"Verified report: {category.replace('_', ' ')}",
            },
            i,
            "verified_report",
        )
        if rec:
            records.append(rec)
    return IncidentSet.from_records(records)


# --------------------------------------------------------------------------- model
class RuleBasedRiskModel:
    """Interpretable baseline. Also provides the contribution data used for explanations."""

    model_type = "rule_based_v3"

    def __init__(
        self,
        incidents: IncidentSet,
        hotspots: Optional[List[Dict[str, Any]]] = None,
        facilities: Optional[FacilitySet] = None,
    ):
        self.incidents = incidents
        self.facilities = facilities if facilities is not None else FacilitySet.empty()
        self.hotspots = hotspots or []
        self._h_lat = np.array([h["latitude"] for h in self.hotspots], dtype=float)
        self._h_lng = np.array([h["longitude"] for h in self.hotspots], dtype=float)
        self._h_rad = np.array([h.get("radiusMeters", 300.0) for h in self.hotspots], dtype=float)
        self._h_str = np.array([h.get("strength", 0.5) for h in self.hotspots], dtype=float)

    def with_extra(self, extra: IncidentSet) -> "RuleBasedRiskModel":
        clone = RuleBasedRiskModel(self.incidents.concat(extra), self.hotspots, self.facilities)
        return clone

    # -- core scoring --------------------------------------------------------
    def score_points(self, lats: np.ndarray, lngs: np.ndarray, hour: float, mode: str = "DRIVE") -> Dict[str, np.ndarray]:
        inc = self.incidents
        n = len(lats)
        risk = np.empty(n)
        has_data = np.zeros(n, dtype=bool)
        contributions = np.zeros(inc.size)
        min_dist = np.full(inc.size, np.inf)
        amp = 1.0 + NIGHT_AMPLIFIER.get(mode, 0.5) * night_factor(hour)

        if inc.size:
            t_rel = time_relevance(hour, inc.slot_hour)
            w = inc.weight * (inc.severity / 5.0) * t_rel
            if mode == "WALK" and inc.records:
                w = w * np.array([WALK_CATEGORY_MULTIPLIER.get(r["category"], 1.0) for r in inc.records])
            haz_mask = ~inc.is_safe
            safe_mask = inc.is_safe

        for start in range(0, n, BLOCK):
            sl = slice(start, min(n, start + BLOCK))
            hazard = np.zeros(sl.stop - sl.start)
            mitigation = np.zeros_like(hazard)

            if inc.size:
                d = distance_matrix_m(lats[sl], lngs[sl], inc.lat, inc.lng)
                sig = inc.sigma[None, :]
                has_data[sl] = (d <= np.maximum(config.DATA_COVERAGE_RADIUS_M, 1.5 * sig)).any(axis=1)
                near = d <= np.maximum(config.SEARCH_RADIUS_M, 2.5 * sig)
                k = gaussian_kernel(d, sig) * near
                contrib = k * w[None, :] * haz_mask[None, :]
                hazard = contrib.sum(axis=1)
                contributions += contrib.sum(axis=0)
                min_dist = np.minimum(min_dist, np.where(haz_mask[None, :], d, np.inf).min(axis=0))

                ks = gaussian_kernel(d, 300.0) * (d <= 800.0) * safe_mask[None, :]
                mitigation = np.minimum(0.35, 0.15 * ks.sum(axis=1))

            fac = self.facilities
            if fac.size:
                # Help nearby: police stations help more than hospitals. Total mitigation is capped.
                df = distance_matrix_m(lats[sl], lngs[sl], fac.lat, fac.lng)
                strength = np.where(fac.is_police, 0.12, 0.05)
                help_near = (gaussian_kernel(df, 300.0) * (df <= 800.0) * strength[None, :]).sum(axis=1)
                mitigation = mitigation + help_near

            mitigation = np.minimum(0.40, mitigation)

            if len(self._h_lat):
                dh = distance_matrix_m(lats[sl], lngs[sl], self._h_lat, self._h_lng)
                hk = gaussian_kernel(dh, self._h_rad[None, :] + 150.0)
                hazard = hazard + 0.5 * (hk * self._h_str[None, :]).sum(axis=1)

            total = hazard * amp * (1.0 - mitigation)
            r = 1.0 - np.exp(-1.2 * total)
            r = np.maximum(config.MIN_KNOWN_AREA_RISK, r)
            risk[sl] = np.where(has_data[sl], r, config.UNKNOWN_AREA_RISK)

        return {"risk": risk, "has_data": has_data, "contributions": contributions, "min_dist": min_dist}


# --------------------------------------------------------------------------- routes
def _rolling_mean(values: np.ndarray, window: int = 3) -> np.ndarray:
    if len(values) < window:
        return values
    kernel = np.ones(window) / window
    return np.convolve(values, kernel, mode="valid")


def aggregate_route_risk(seg_risk: np.ndarray, seg_len: np.ndarray) -> Dict[str, float]:
    """Combine segment risks. A route with one very risky stretch must not look safe."""
    total = float(seg_len.sum()) or 1.0
    mean = float((seg_risk * seg_len).sum() / total)
    peak = float(_rolling_mean(seg_risk, 3).max()) if len(seg_risk) else 0.0
    exposure = float(seg_len[seg_risk >= HIGH_RISK_THRESHOLD].sum() / total)
    route_risk = 0.35 * mean + 0.40 * peak + 0.25 * exposure
    return {
        "mean": mean,
        "peak": peak,
        "exposure_fraction": exposure,
        "exposure_m": float(seg_len[seg_risk >= HIGH_RISK_THRESHOLD].sum()),
        "route_risk": route_risk,
    }


def _display_chunks(segs: Dict[str, np.ndarray], seg_risk: np.ndarray, max_chunks: int = 40) -> List[Dict[str, Any]]:
    n = len(seg_risk)
    size = max(1, math.ceil(n / max_chunks))
    chunks = []
    for i, start in enumerate(range(0, n, size)):
        stop = min(n, start + size)
        coords = [{"latitude": float(segs["start"][start][0]), "longitude": float(segs["start"][start][1])}]
        coords += [{"latitude": float(e[0]), "longitude": float(e[1])} for e in segs["end"][start:stop]]
        risk = float(seg_risk[start:stop].max())
        safety = round(100 - risk * 100)
        chunks.append(
            {
                "id": f"seg-{i}",
                "coordinates": coords,
                "riskScore": round(risk * 100),
                "riskLevel": risk_level_from_safety(safety),
            }
        )
    return chunks


def assess_route(model: RuleBasedRiskModel, route: Dict[str, Any], hour: float, mode: str = "DRIVE") -> Dict[str, Any]:
    coords = [(c["latitude"], c["longitude"]) for c in route.get("coordinates", [])]
    segs = segment_route(coords, config.SEGMENT_LENGTH_M)
    scored = model.score_points(segs["mid"][:, 0], segs["mid"][:, 1], hour, mode)
    agg = aggregate_route_risk(scored["risk"], segs["length"])

    risk_score = round(agg["route_risk"] * 100)
    safety_score = max(0, min(100, 100 - risk_score))
    coverage = float(scored["has_data"].mean())

    inc = model.incidents
    near_ids = np.where((scored["min_dist"] <= np.maximum(300.0, inc.sigma)) & (scored["contributions"] > 0))[0]
    near_ids = near_ids[np.argsort(-scored["contributions"][near_ids])]
    hotspots, warnings = [], []
    for idx in near_ids[:8]:
        rec = inc.records[idx]
        hotspots.append(
            {
                "id": rec["id"],
                "category": rec["category"],
                "latitude": rec["latitude"],
                "longitude": rec["longitude"],
                "severity": rec["severity"],
                "distanceMeters": round(float(scored["min_dist"][idx])),
                "description": rec.get("incident_type", ""),
            }
        )
    for h in hotspots[:3]:
        rec = inc.records[inc.ids.index(h["id"])]
        place = rec.get("area") or rec.get("road_name") or "this stretch"
        note = f" {rec['safety_notes']}" if rec.get("safety_notes") else ""
        approx = " Location is approximate." if (rec.get("precision_m") or 0) > 400 else ""
        warnings.append(f"{place}: {rec.get('incident_type', rec['category'])} (~{h['distanceMeters']} m from route).{approx}{note}".strip())
    if coverage < 0.5:
        warnings.append(
            f"Limited data: only {round(coverage * 100)}% of this route has nearby safety records, so the score is less reliable."
        )

    police_info: Dict[str, Any] = {}
    fac = model.facilities
    if fac.is_police.any():
        pl, pg = fac.lat[fac.is_police], fac.lng[fac.is_police]
        d_station = distance_matrix_m(segs["mid"][:, 0], segs["mid"][:, 1], pl, pg).min(axis=0)  # per station
        police_info = {
            "nearestPoliceMeters": round(float(d_station.min())),
            "policeStationsNearRoute": int((d_station <= 300.0).sum()),
        }

    return {
        **police_info,
        "id": route.get("id"),
        "name": route.get("name"),
        "distanceMeters": route.get("distanceMeters"),
        "durationSeconds": route.get("durationSeconds"),
        "riskScore": risk_score,
        "safetyScore": safety_score,
        "riskLevel": risk_level_from_safety(safety_score),
        "maxSegmentRisk": round(float(scored["risk"].max()) * 100),
        "highRiskExposureMeters": round(agg["exposure_m"]),
        "dataCoverage": round(coverage, 2),
        "segmentCount": int(len(segs["length"])),
        "warnings": warnings,
        "hotspots": hotspots,
        "segments": _display_chunks(segs, scored["risk"]),
    }


def choose_best_route(assessed: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Lowest risk after a transparent detour penalty; reject absurd detours."""
    durations = [a["durationSeconds"] or 0 for a in assessed]
    fastest = min((d for d in durations if d > 0), default=0)

    def penalty(a: Dict[str, Any]) -> float:
        if not fastest or not a["durationSeconds"]:
            return 0.0
        return config.DETOUR_PENALTY_PER_10PCT * max(0.0, (a["durationSeconds"] / fastest - 1.0) * 10.0)

    candidates = [
        a for a in assessed
        if not fastest or not a["durationSeconds"] or a["durationSeconds"] <= fastest * config.MAX_DETOUR_FACTOR
    ] or assessed

    for a in assessed:
        a["utility"] = round(-(a["riskScore"] + penalty(a)), 2)
    return max(candidates, key=lambda a: (a["utility"], -(a["durationSeconds"] or 0)))


def explain(best: Dict[str, Any], assessed: List[Dict[str, Any]]) -> str:
    fastest = min(assessed, key=lambda a: a["durationSeconds"] or 1e12)
    parts = [f"{best['name']} has the lowest assessed risk after weighing travel time (safety {best['safetyScore']}/100, {best['riskLevel']})."]
    if len(assessed) == 1:
        parts = [f"{best['name']} is the only route available (safety {best['safetyScore']}/100, {best['riskLevel']})."]
    elif best["id"] == fastest["id"]:
        parts.append("It is also the fastest option.")
    else:
        extra_min = round(((best["durationSeconds"] or 0) - (fastest["durationSeconds"] or 0)) / 60)
        diff = best["safetyScore"] - fastest["safetyScore"]
        parts.append(f"It takes about {max(extra_min, 0)} min longer than the fastest route ({fastest['name']}) but is {max(diff, 0)} points safer.")
    if best["highRiskExposureMeters"] > 0:
        parts.append(f"About {best['highRiskExposureMeters']} m of the route passes through higher-risk stretches.")
    elif best["maxSegmentRisk"] >= 40:
        parts.append(f"Its riskiest stretch scores {best['maxSegmentRisk']}/100 but stays below the high-risk threshold.")
    else:
        parts.append("No higher-risk stretches were found along it in the available data.")
    if best["dataCoverage"] < 0.5:
        parts.append("Data coverage here is limited, so treat this as a rough guide only.")
    return " ".join(parts)


def assess_routes(
    model: RuleBasedRiskModel,
    routes: List[Dict[str, Any]],
    hour: float,
    extra: Optional[IncidentSet] = None,
    mode: str = "DRIVE",
) -> Dict[str, Any]:
    active = model.with_extra(extra) if extra is not None and extra.size else model
    assessed = [assess_route(active, r, hour, mode) for r in routes]
    best = choose_best_route(assessed)
    ordered = sorted(assessed, key=lambda a: -a["utility"])
    return {
        "recommendedRouteId": best["id"],
        "recommendedRouteName": best["name"],
        "aiExplanation": explain(best, assessed),
        "routes": ordered,
    }
