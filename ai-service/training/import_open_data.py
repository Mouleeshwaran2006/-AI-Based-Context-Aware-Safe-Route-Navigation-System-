"""Import an open incident dataset into the local training CSV format."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd


PRESETS = {"chicago"}


def import_chicago(input_path: Path, since: str | None = None) -> pd.DataFrame:
    df = pd.read_csv(input_path)
    required = {"Latitude", "Longitude", "Primary Type", "Date"}
    missing = required.difference(df.columns)
    if missing:
        raise ValueError(f"Chicago CSV is missing required column(s): {sorted(missing)}")

    out = pd.DataFrame({
        "latitude": pd.to_numeric(df["Latitude"], errors="coerce"),
        "longitude": pd.to_numeric(df["Longitude"], errors="coerce"),
        "category": df["Primary Type"].fillna("other").astype(str).str.strip().str.lower().str.replace(r"\W+", "_", regex=True),
        "severity": 2,
        "timestamp": pd.to_datetime(df["Date"], errors="coerce"),
    })
    out = out.dropna(subset=["latitude", "longitude", "timestamp"])
    if since:
        threshold = pd.Timestamp(since)
        out = out[out["timestamp"] >= threshold]
    out = out.reset_index(drop=True)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--preset", required=True, choices=sorted(PRESETS))
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--since", help="inclusive ISO date, for example 2021-01-01")
    ap.add_argument("--output", required=True, type=Path)
    args = ap.parse_args()

    if args.preset == "chicago":
        out = import_chicago(args.input, args.since)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    out.to_csv(args.output, index=False)
    report = {
        "preset": args.preset,
        "input": str(args.input),
        "output": str(args.output),
        "rows": len(out),
        "since": args.since,
    }
    report_path = Path(str(args.output) + ".import.json")
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
