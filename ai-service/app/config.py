"""Runtime configuration for the AI service (all values overridable via env)."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except ValueError:
        return default


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


# Data / model locations
INCIDENTS_PATH = Path(os.getenv("INCIDENTS_PATH", BASE_DIR / "data" / "processed" / "incidents.csv"))
HOTSPOTS_PATH = Path(os.getenv("HOTSPOTS_PATH", BASE_DIR / "saved_models" / "hotspots.json"))
FACILITIES_PATH = Path(os.getenv("FACILITIES_PATH", BASE_DIR / "data" / "processed" / "facilities.json"))
MODEL_PATH = Path(os.getenv("MODEL_PATH", BASE_DIR / "saved_models" / "risk_model.joblib"))

# Segment based route evaluation (plan section 5: ~100 m segments)
SEGMENT_LENGTH_M = _float("SEGMENT_LENGTH_M", 100.0)
SEARCH_RADIUS_M = _float("SEARCH_RADIUS_M", 1000.0)
KERNEL_SIGMA_M = _float("KERNEL_SIGMA_M", 350.0)
DATA_COVERAGE_RADIUS_M = _float("DATA_COVERAGE_RADIUS_M", 1500.0)

# Risk used where we have NO data nearby. "No records" is not the same as "safe".
UNKNOWN_AREA_RISK = _float("UNKNOWN_AREA_RISK", 0.20)
MIN_KNOWN_AREA_RISK = _float("MIN_KNOWN_AREA_RISK", 0.04)

# Route selection: each +10% travel time must buy at least this many risk points
DETOUR_PENALTY_PER_10PCT = _float("DETOUR_PENALTY_PER_10PCT", 2.0)
MAX_DETOUR_FACTOR = _float("MAX_DETOUR_FACTOR", 1.6)

# Optional shared secret between the Node backend and this service
INTERNAL_API_KEY = os.getenv("AI_SERVICE_API_KEY", "").strip()

# Request size guards
MAX_ROUTES_PER_REQUEST = _int("MAX_ROUTES_PER_REQUEST", 6)
MAX_POINTS_PER_ROUTE = _int("MAX_POINTS_PER_ROUTE", 20000)
MAX_CROWD_REPORTS = _int("MAX_CROWD_REPORTS", 500)
