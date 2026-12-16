"""Clean a raw crime / incident CSV into the format the service and training scripts expect.

    python -m app.preprocessing.cleaning --input data/raw/crimes.csv --output data/processed/incidents.csv

Output columns: id, latitude, longitude, category, severity, timestamp, hour (+ optional
area, road_name, incident_type, lighting_rating, safety_notes when present in the input).
A ``<output>.report.json`` file records exactly what was dropped and why, so the cleaning
step is documented and reproducible.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import pandas as pd

from app.data_loader import DEFAULT_SEVERITY

COLUMN_ALIASES = {
    "latitude": ["latitude", "lat", "y"],
    "longitude": ["longitude", "lng", "lon", "long", "x"],
    "category": ["category", "crime_type", "crime", "incident_type", "type", "offence", "offense"],
    "severity": ["severity", "severity_score", "level"],
    "timestamp": ["timestamp", "datetime", "occurred_at", "date_time", "date", "occurred_date"],
    "hour": ["hour"],
}
OPTIONAL_COLUMNS = ["area", "road_name", "incident_type", "lighting_rating", "safety_notes"]

# Rough Tamil Nadu bounding box (pass --no-bbox to disable)
TAMIL_NADU_BBOX = (7.9, 13.7, 76.1, 80.5)  # min_lat, max_lat, min_lng, max_lng


def _rename_with_aliases(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
    rename: Dict[str, str] = {}
    for target, options in COLUMN_ALIASES.items():
        if target in df.columns:
            continue
        for option in options:
            if option in df.columns and option not in rename.values():
                rename[option] = target
                break
    return df.rename(columns=rename)


def clean_dataframe(
    df: pd.DataFrame,
    bbox: Optional[Tuple[float, float, float, float]] = TAMIL_NADU_BBOX,
    dayfirst: bool = False,
) -> Tuple[pd.DataFrame, Dict[str, Any]]:
    report: Dict[str, Any] = {"rows_in": int(len(df))}
    df = _rename_with_aliases(df)

    missing = [c for c in ("latitude", "longitude") if c not in df.columns]
    if missing:
        raise ValueError(f"Input is missing required column(s): {missing}. Found: {list(df.columns)}")

    df["latitude"] = pd.to_numeric(df["latitude"], errors="coerce")
    df["longitude"] = pd.to_numeric(df["longitude"], errors="coerce")
    valid = df["latitude"].between(-90, 90) & df["longitude"].between(-180, 180)
    report["dropped_invalid_coordinates"] = int((~valid).sum())
    df = df[valid].copy()

    if bbox is not None:
        min_lat, max_lat, min_lng, max_lng = bbox
        inside = df["latitude"].between(min_lat, max_lat) & df["longitude"].between(min_lng, max_lng)
        report["dropped_outside_bbox"] = int((~inside).sum())
        df = df[inside].copy()

    if "category" not in df.columns:
        df["category"] = "other"
    df["category"] = df["category"].fillna("other").astype(str).str.strip().str.lower().str.replace(r"\s+", "_", regex=True)

    if "timestamp" in df.columns:
        df["timestamp"] = pd.to_datetime(df["timestamp"], errors="coerce", dayfirst=dayfirst)
    else:
        df["timestamp"] = pd.NaT
    report["rows_without_timestamp"] = int(df["timestamp"].isna().sum())

    if "severity" in df.columns:
        df["severity"] = pd.to_numeric(df["severity"], errors="coerce")
    else:
        df["severity"] = float("nan")
    filled = df["severity"].isna()
    if filled.any():
        df.loc[filled, "severity"] = df.loc[filled, "category"].map(DEFAULT_SEVERITY).fillna(2)
    report["severity_filled_from_category_default"] = int(filled.sum())
    df["severity"] = df["severity"].round().clip(1, 5).astype(int)

    if "hour" in df.columns:
        df["hour"] = pd.to_numeric(df["hour"], errors="coerce")
    else:
        df["hour"] = float("nan")
    from_ts = df["hour"].isna() & df["timestamp"].notna() & ((df["timestamp"].dt.hour > 0) | (df["timestamp"].dt.minute > 0))
    df.loc[from_ts, "hour"] = df.loc[from_ts, "timestamp"].dt.hour
    df["hour"] = df["hour"].astype("Int64")

    before = len(df)
    df = df.drop_duplicates(subset=["latitude", "longitude", "timestamp", "category"])
    report["dropped_duplicates"] = int(before - len(df))

    df = df.reset_index(drop=True)
    df.insert(0, "id", [f"inc-{i:06d}" for i in range(len(df))])
    keep = ["id", "latitude", "longitude", "category", "severity", "timestamp", "hour"]
    keep += [c for c in OPTIONAL_COLUMNS if c in df.columns]
    report["rows_out"] = int(len(df))
    report["categories"] = {k: int(v) for k, v in df["category"].value_counts().items()}
    if df["timestamp"].notna().any():
        report["date_range"] = [str(df["timestamp"].min()), str(df["timestamp"].max())]
    return df[keep], report


def clean_csv(input_path: Path, output_path: Path, bbox=TAMIL_NADU_BBOX, dayfirst: bool = False) -> Dict[str, Any]:
    raw = pd.read_csv(input_path)
    cleaned, report = clean_dataframe(raw, bbox=bbox, dayfirst=dayfirst)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cleaned.to_csv(output_path, index=False)
    report["input"] = str(input_path)
    report["output"] = str(output_path)
    Path(str(output_path) + ".report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--output", default=Path("data/processed/incidents.csv"), type=Path)
    ap.add_argument("--no-bbox", action="store_true", help="do not filter to the Tamil Nadu bounding box")
    ap.add_argument("--dayfirst", action="store_true", help="dates are DD-MM-YYYY")
    args = ap.parse_args()
    report = clean_csv(args.input, args.output, None if args.no_bbox else TAMIL_NADU_BBOX, args.dayfirst)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
