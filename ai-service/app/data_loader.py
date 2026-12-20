"""Load incident records from a real dataset (preferred) or the illustrative seed.

Every record is normalised to the same keys:

    id, latitude, longitude, category, severity (1-5), hour (0-23 or None),
    time_slot, occurred_date (ISO str or None), lighting_rating (1-5 or None),
    area, road_name, incident_type, safety_notes, trust (0-1), source
"""

from __future__ import annotations

import csv
import json
import logging
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app import config
from app.geo import valid_coordinate

try:
    from app.tamilnadu_data import SEED_PROVENANCE, TAMILNADU_HISTORICAL_DATA
except ImportError:  # pragma: no cover - script execution fallback
    from tamilnadu_data import SEED_PROVENANCE, TAMILNADU_HISTORICAL_DATA

log = logging.getLogger("safe-route.data")

# Hour at the centre of each named slot (used to compare incident time vs travel time)
SLOT_CENTER_HOUR = {
    "late_night": 1.5,
    "early_morning": 5.0,
    "morning": 9.0,
    "afternoon": 14.0,
    "evening": 18.5,
    "night": 22.0,
}

DEFAULT_SEVERITY = {
    "harassment": 4,
    "assault": 5,
    "chain_snatching": 3,
    "crowded_theft": 2,
    "theft": 2,
    "isolated_stretch": 3,
    "poor_lighting": 3,
    "accident_blackspot": 3,
    "pedestrian_hazard": 3,
    "waterlogging_hazard": 2,
    "safe_corridor": 1,
}


def hour_to_slot(hour: Optional[int]) -> Optional[str]:
    if hour is None:
        return None
    if hour < 4:
        return "late_night"
    if hour < 6:
        return "early_morning"
    if hour < 12:
        return "morning"
    if hour < 17:
        return "afternoon"
    if hour < 20:
        return "evening"
    return "night"


def _parse_datetime(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
        "%d-%m-%Y %H:%M",
        "%d-%m-%Y",
        "%d/%m/%Y %H:%M",
        "%d/%m/%Y",
    ):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return None


def normalise_record(raw: Dict[str, Any], index: int, source: str, default_trust: float = 1.0) -> Optional[Dict[str, Any]]:
    """Validate and normalise one raw record. Returns None if unusable."""
    try:
        lat = float(raw.get("latitude", raw.get("lat")))
        lng = float(raw.get("longitude", raw.get("lng", raw.get("lon"))))
    except (TypeError, ValueError):
        return None
    if not valid_coordinate(lat, lng):
        return None

    category = str(raw.get("category") or raw.get("crime_type") or "other").strip().lower().replace(" ", "_")

    try:
        severity = int(round(float(raw.get("severity"))))
    except (TypeError, ValueError):
        severity = DEFAULT_SEVERITY.get(category, 2)
    severity = max(1, min(5, severity))

    when = _parse_datetime(raw.get("timestamp") or raw.get("occurred_date") or raw.get("date"))
    hour: Optional[int] = None
    if raw.get("hour") not in (None, ""):
        try:
            hour = int(float(raw["hour"])) % 24
        except (TypeError, ValueError):
            hour = None
    elif when is not None and (when.hour or when.minute):
        hour = when.hour

    slot = raw.get("time_slot") or hour_to_slot(hour)
    if slot not in SLOT_CENTER_HOUR:
        slot = None
    if hour is None and slot:
        hour = int(SLOT_CENTER_HOUR[slot]) % 24

    lighting = raw.get("lighting_rating")
    try:
        lighting = max(1, min(5, int(float(lighting)))) if lighting not in (None, "") else None
    except (TypeError, ValueError):
        lighting = None

    precision = None
    try:
        if raw.get("precision_m") not in (None, ""):
            precision = max(0.0, float(raw["precision_m"]))
    except (TypeError, ValueError):
        precision = None

    return {
        "id": str(raw.get("id") or f"{source}-{index:05d}"),
        "latitude": lat,
        "longitude": lng,
        "category": category,
        "severity": severity,
        "hour": hour,
        "time_slot": slot,
        "occurred_date": when.date().isoformat() if when else None,
        "lighting_rating": lighting,
        "area": raw.get("area") or "",
        "road_name": raw.get("road_name") or "",
        "incident_type": raw.get("incident_type") or category.replace("_", " "),
        "safety_notes": raw.get("safety_notes") or "",
        "trust": max(0.0, min(1.0, float(raw.get("trust") or default_trust))),
        "source": source,
        # How uncertain the location is, in metres (media reports are often "near X", not exact)
        "precision_m": precision,
        "source_url": raw.get("source_url") or "",
        "outlets": raw.get("outlets") or "",
        "report_count": int(float(raw["report_count"])) if raw.get("report_count") not in (None, "") else None,
    }


def _read_csv(path: Path) -> List[Dict[str, Any]]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def load_incidents(path: Optional[Path] = None) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    """Return (records, provenance). Prefers a real CSV, falls back to seed data."""
    csv_path = Path(path) if path else config.INCIDENTS_PATH

    if csv_path.exists():
        raw_rows = _read_csv(csv_path)
        records = [r for i, row in enumerate(raw_rows) if (r := normalise_record(row, i, "dataset")) is not None]
        dropped = len(raw_rows) - len(records)
        if records:
            if dropped:
                log.warning("Dropped %d unusable rows from %s", dropped, csv_path)
            provenance = {
                "name": csv_path.name,
                "verified": False,  # nothing here has been independently verified unless the dataset card says so
                "kind": "dataset",
                "basis": "dataset",
                "path": str(csv_path),
                "records": len(records),
                "droppedRows": dropped,
                "description": "Dataset supplied by the project team (see docs for its original source).",
            }
            # A dataset card written by the build tools (e.g. news_build) describes where the data came from
            card_path = Path(str(csv_path) + ".meta.json")
            if card_path.exists():
                try:
                    card = json.loads(card_path.read_text(encoding="utf-8"))
                    for key in ("name", "basis", "verified", "description", "caveats", "dateFrom", "dateTo", "outlets", "method"):
                        if key in card:
                            provenance[key] = card[key]
                except (OSError, json.JSONDecodeError):
                    log.warning("Could not read dataset card %s", card_path)
            return records, provenance
        log.warning("%s exists but has no usable rows; falling back to seed data", csv_path)

    records = [
        r
        for i, row in enumerate(TAMILNADU_HISTORICAL_DATA)
        if (r := normalise_record(row, i, "seed")) is not None
    ]
    return records, {
        **SEED_PROVENANCE,
        "kind": "seed",
        "basis": "sample",
        "records": len(records),
        "warning": "Using illustrative seed data. Add a real dataset at data/processed/incidents.csv.",
    }
