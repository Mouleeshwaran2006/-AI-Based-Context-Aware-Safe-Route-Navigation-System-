"""Build the complete place list for the project's districts from OpenStreetMap (free, run once).

    python -m training.build_gazetteer                       # Chennai + Kancheepuram + Chengalpattu
    python -m training.build_gazetteer --region chennai-region --output data/news/gazetteer_chennai_region.csv

For every locality (city, town, suburb, neighbourhood, village, hamlet...) inside each district's boundary it
records English and Tamil name, district, coordinates and place type. The news tools use it to (1) suggest
areas from headlines, (2) place incidents without guessing, and (3) refuse places outside your districts.
Data (c) OpenStreetMap contributors, ODbL. Read the counts it prints: a district with 0 places means the
boundary name was not found: check the spelling in data/news/regions.json ("osm_names") on overpass-turbo.eu.
"""

from __future__ import annotations

import argparse
import csv
import json
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

from training.news_common import load_region, user_agent

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
PLACE_TYPES = "city|town|village|suburb|neighbourhood|quarter|hamlet|locality"
COLUMNS = ["name", "tamil", "district", "lat", "lon", "kind"]


def build_query(osm_name_regex: str) -> str:
    return (
        "[out:json][timeout:180];"
        f'rel["boundary"="administrative"]["admin_level"="5"]["name"~"{osm_name_regex}"];map_to_area->.d;'
        f'nwr["place"~"^({PLACE_TYPES})$"](area.d);out tags center;'
    )


def parse_places(payload: Dict[str, Any], district: str) -> List[Dict[str, Any]]:
    """Overpass elements -> place rows. A place needs an English-letter name and a coordinate; its Tamil
    spelling comes from name:ta (or from a Tamil-script name tag)."""
    out: List[Dict[str, Any]] = []
    seen = set()
    for el in payload.get("elements", []):
        tags = el.get("tags", {})
        lat = el.get("lat", (el.get("center") or {}).get("lat"))
        lng = el.get("lon", (el.get("center") or {}).get("lon"))
        english = (tags.get("name:en") or tags.get("name") or "").strip()
        if not english.isascii():
            english = ""  # Tamil-only entries cannot be matched by an English headline
        if not english or lat is None or lng is None or english.lower() in seen:
            continue
        seen.add(english.lower())
        raw_name = (tags.get("name") or "").strip()
        tamil = (tags.get("name:ta") or (raw_name if raw_name and not raw_name.isascii() else "")).strip()
        out.append({"name": english, "tamil": tamil, "district": district,
                    "lat": round(float(lat), 5), "lon": round(float(lng), 5), "kind": tags.get("place", "")})
    return out


def merge_districts(per_district: Dict[str, List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """Same name in two districts: the second becomes 'Name (District)' so both stay addressable."""
    merged: List[Dict[str, Any]] = []
    taken: Dict[str, str] = {}
    for district, places in per_district.items():
        for place in places:
            row = dict(place)
            key = row["name"].lower()
            if key in taken and taken[key] != district:
                row["name"] = f"{row['name']} ({district})"
            taken.setdefault(key, district)
            merged.append(row)
    return sorted(merged, key=lambda r: (r["district"], r["name"].lower()))


def fetch(osm_name_regex: str, url: str = OVERPASS_URL) -> Dict[str, Any]:
    data = urllib.parse.urlencode({"data": build_query(osm_name_regex)}).encode()
    request = urllib.request.Request(url, data=data, headers={"User-Agent": user_agent()})
    with urllib.request.urlopen(request, timeout=240) as response:
        return json.loads(response.read().decode("utf-8"))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--region", default="chennai-region")
    ap.add_argument("--output", type=Path, default=Path("data/news/gazetteer_chennai_region.csv"))
    args = ap.parse_args()

    region = load_region(args.region)
    per_district: Dict[str, List[Dict[str, Any]]] = {}
    for district, info in region["districts"].items():
        try:
            per_district[district] = parse_places(fetch(info["osm_names"]), district)
        except Exception as error:
            raise SystemExit(f"Could not download {district} from OpenStreetMap ({type(error).__name__}: {error}). Nothing was written; try again later.")
        print(f"{district:14} {len(per_district[district]):4} places")
    rows = merge_districts(per_district)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    empty = [d for d, p in per_district.items() if not p]
    print(f"\nSaved {len(rows)} places to {args.output}")
    if empty:
        print(f"WARNING: no places found for {', '.join(empty)}. Check 'osm_names' in data/news/regions.json.")


if __name__ == "__main__":
    main()
