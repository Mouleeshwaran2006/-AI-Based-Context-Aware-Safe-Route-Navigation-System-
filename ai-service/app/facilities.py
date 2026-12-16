"""Police stations and hospitals (plan section 3.1) from free OpenStreetMap data.

Fetch once with:  python -m training.fetch_facilities --bbox 12.9,80.1,13.2,80.35
which writes data/processed/facilities.json. Nearby facilities slightly lower a segment's
estimated risk (help is close); they never count as "data coverage" on their own.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

from app import config
from app.geo import valid_coordinate

log = logging.getLogger("safe-route.facilities")
FACILITY_TYPES = ("police", "hospital")


@dataclass
class FacilitySet:
    ids: List[str]
    lat: np.ndarray
    lng: np.ndarray
    is_police: np.ndarray  # bool: police station, otherwise hospital

    @property
    def size(self) -> int:
        return len(self.ids)

    @classmethod
    def empty(cls) -> "FacilitySet":
        return cls([], np.zeros(0), np.zeros(0), np.zeros(0, dtype=bool))

    @classmethod
    def from_records(cls, records: List[Dict[str, Any]]) -> "FacilitySet":
        good = [
            r for r in records
            if r.get("type") in FACILITY_TYPES and valid_coordinate(r.get("latitude"), r.get("longitude"))
        ]
        if not good:
            return cls.empty()
        return cls(
            ids=[str(r.get("id", i)) for i, r in enumerate(good)],
            lat=np.array([float(r["latitude"]) for r in good]),
            lng=np.array([float(r["longitude"]) for r in good]),
            is_police=np.array([r["type"] == "police" for r in good], dtype=bool),
        )


def load_facilities(path: Optional[Path] = None) -> FacilitySet:
    file = Path(path) if path else config.FACILITIES_PATH
    if not file.exists():
        return FacilitySet.empty()
    try:
        data = json.loads(file.read_text(encoding="utf-8"))
        return FacilitySet.from_records(list(data.get("facilities", [])))
    except (OSError, json.JSONDecodeError) as exc:
        log.warning("Could not read facilities file %s: %s", file, exc)
        return FacilitySet.empty()
