"""Convert a public crime dataset into the raw CSV our cleaning script expects.

WHY THIS EXISTS
Incident-level crime data WITH coordinates is not publicly released for Tamil Nadu (only district /
city totals are; see docs/DATA_SOURCES.md). To still prove that the training pipeline works on
REAL data, you can validate it on a public dataset from another city and report it honestly as
"pipeline validated on <city> open data". Never deploy a model trained on another city to Tamil
Nadu: the app would be making up safety scores.

    python -m training.import_open_data --preset chicago --input Crimes_-_2001_to_Present.csv \
        --since 2021-01-01 --output data/benchmark/chicago_raw.csv
    python -m app.preprocessing.cleaning --input data/benchmark/chicago_raw.csv \
        --output data/benchmark/chicago.csv --no-bbox
    python -m training.train_clustering  --input data/benchmark/chicago.csv --out-dir saved_models/benchmark
    python -m training.train_risk_model  --input data/benchmark/chicago.csv --out-dir saved_models/benchmark

Only offences against people / street safety are kept, mapped to our categories. The mapping is an
APPROXIMATION (e.g. robbery stands in for street snatching); state that in your report.
"""

from __future__ import annotations

import argparse
import csv
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Iterator, Optional, Tuple

# (category, severity 1-5)
CHICAGO_MAPPING: Dict[str, Tuple[str, int]] = {
    "ASSAULT": ("assault", 3),
    "BATTERY": ("assault", 3),
    "ROBBERY": ("chain_snatching", 3),
    "THEFT": ("theft", 2),
    "CRIM SEXUAL ASSAULT": ("assault", 5),
    "CRIMINAL SEXUAL ASSAULT": ("assault", 5),
    "SEX OFFENSE": ("harassment", 4),
    "STALKING": ("harassment", 3),
    "INTIMIDATION": ("harassment", 3),
    "PUBLIC INDECENCY": ("harassment", 2),
    "KIDNAPPING": ("assault", 5),
    "HOMICIDE": ("assault", 5),
}

PRESETS: Dict[str, Dict[str, Any]] = {
    "chicago": {
        "lat": "Latitude",
        "lng": "Longitude",
        "time": "Date",
        "type": "Primary Type",
        "time_formats": ["%m/%d/%Y %I:%M:%S %p"],
        "mapping": CHICAGO_MAPPING,
        "source": "City of Chicago Data Portal - Crimes 2001 to Present",
    },
}


def parse_time(text: str, formats) -> Optional[datetime]:
    for fmt in formats:
        try:
            return datetime.strptime(text.strip(), fmt)
        except ValueError:
            continue
    return None


def convert(
    input_path: Path,
    preset: Dict[str, Any],
    since: Optional[datetime] = None,
    max_rows: Optional[int] = None,
) -> Iterator[Dict[str, Any]]:
    """Stream rows (the real files are >1 GB) and yield mapped, valid records."""
    kept = 0
    with input_path.open("r", encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            mapped = preset["mapping"].get((row.get(preset["type"]) or "").strip().upper())
            if mapped is None:
                continue
            try:
                lat = float(row[preset["lat"]])
                lng = float(row[preset["lng"]])
            except (KeyError, ValueError):
                continue  # records without coordinates are common and unusable
            when = parse_time(row.get(preset["time"], ""), preset["time_formats"])
            if when is None or (since and when < since):
                continue
            yield {
                "latitude": lat,
                "longitude": lng,
                "category": mapped[0],
                "severity": mapped[1],
                "timestamp": when.strftime("%Y-%m-%d %H:%M:%S"),
            }
            kept += 1
            if max_rows and kept >= max_rows:
                return


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--preset", required=True, choices=sorted(PRESETS))
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--output", required=True, type=Path)
    ap.add_argument("--since", help="only incidents on/after this date, YYYY-MM-DD")
    ap.add_argument("--max-rows", type=int, help="stop after this many kept rows (quick experiments)")
    args = ap.parse_args()

    preset = PRESETS[args.preset]
    since = datetime.strptime(args.since, "%Y-%m-%d") if args.since else None
    args.output.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with args.output.open("w", encoding="utf-8", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=["latitude", "longitude", "category", "severity", "timestamp"])
        writer.writeheader()
        for record in convert(args.input, preset, since, args.max_rows):
            writer.writerow(record)
            count += 1
    print(f"Wrote {count} incidents to {args.output}\nSource to cite: {preset['source']}")
    print("Reminder: use this ONLY to validate the pipeline. Do not deploy a model trained on another city.")


if __name__ == "__main__":
    main()
