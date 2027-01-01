"""Which areas have data and which do not? (the honest answer to "are all areas covered?")

    python -m training.news_coverage

Compares every place in the gazetteer with the built incidents.csv and reports, per district, how many places
have at least one incident (labelled with that area, or within --radius metres). Use data/news/coverage.csv to
decide where to look next. IMPORTANT: a place with no incidents is NOT proven safe; it only means nothing was
found. The app treats such areas as "limited data" instead of "safe".
"""

from __future__ import annotations

import argparse
import csv
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List

from app.geo import haversine_m
from training.news_common import default_gazetteer_path, load_places, read_rows

COLUMNS = ["district", "place", "kind", "incidents_labelled", "incidents_within_radius", "covered", "nearest_incident_m"]


def coverage(places: Dict[str, Dict[str, Any]], incidents: List[Dict[str, str]], radius_m: float = 1500.0) -> List[Dict[str, Any]]:
    pts = []
    for inc in incidents:
        try:
            pts.append((inc.get("id", ""), (inc.get("area") or "").strip().lower(), float(inc["latitude"]), float(inc["longitude"])))
        except (KeyError, ValueError):
            continue
    rows: List[Dict[str, Any]] = []
    for name, info in places.items():
        labelled = {i for i, area, _, _ in pts if area == name.lower()}
        near, nearest = set(), None
        if info["lat"] is not None:
            for i, _, lat, lng in pts:
                d = float(haversine_m(info["lat"], info["lon"], lat, lng))
                nearest = d if nearest is None else min(nearest, d)
                if d <= radius_m:
                    near.add(i)
        rows.append({
            "district": info["district"] or "(unknown)", "place": name, "kind": info["kind"],
            "incidents_labelled": len(labelled), "incidents_within_radius": len(labelled | near),
            "covered": "yes" if (labelled | near) else "no",
            "nearest_incident_m": "" if nearest is None else int(nearest),
        })
    return rows


def summarise(rows: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    by_district: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for r in rows:
        by_district[r["district"]].append(r)
    out: Dict[str, Dict[str, Any]] = {}
    for district, items in sorted(by_district.items()):
        covered = sum(1 for r in items if r["covered"] == "yes")
        out[district] = {"places": len(items), "covered": covered, "percent": round(100 * covered / len(items), 1)}
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gazetteer", type=Path, default=default_gazetteer_path())
    ap.add_argument("--incidents", type=Path, default=Path("data/processed/incidents.csv"))
    ap.add_argument("--output", type=Path, default=Path("data/news/coverage.csv"))
    ap.add_argument("--radius", type=float, default=1500.0)
    args = ap.parse_args()

    places = load_places(args.gazetteer)
    rows = coverage(places, read_rows(args.incidents), args.radius)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"{'district':14} {'places':>7} {'covered':>8} {'%':>6}")
    for district, s in summarise(rows).items():
        print(f"{district:14} {s['places']:>7} {s['covered']:>8} {s['percent']:>5}%")
    gaps = [r for r in rows if r["covered"] == "no" and r["kind"] in ("city", "town", "suburb")][:15]
    if gaps:
        print("\nLargest places with no data yet:", ", ".join(f"{g['place']} ({g['district']})" for g in gaps))
    print(f"\nFull list: {args.output}. No data does not mean safe: the app shows these areas as 'limited data'.")


if __name__ == "__main__":
    main()
