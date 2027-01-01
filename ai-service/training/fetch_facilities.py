"""Download police stations and hospitals from OpenStreetMap (Overpass API, free).

    python -m training.fetch_facilities --city chennai
    python -m training.fetch_facilities --bbox 12.90,80.10,13.25,80.35        # south,west,north,east

Or import an official list you already have (e.g. the "Chennai Police Stations" CSV/KML on data.opencity.in):
    python -m training.fetch_facilities --from-file stations.kml --type police

Keep the box to a city or district: Overpass refuses very large areas, and please be kind to the
public server (run it once and reuse the file). Data (c) OpenStreetMap contributors, ODbL.
"""

from __future__ import annotations

import argparse
import csv
import json
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Tuple

from app import config

OVERPASS_URL = "https://overpass-api.de/api/interpreter"

# Approximate city boxes (south, west, north, east). Widen with --bbox if your area is outside.
CITY_BBOXES: Dict[str, Tuple[float, float, float, float]] = {
    # Chennai + Kancheepuram + Chengalpattu districts (a coarse box: it also covers parts of neighbouring districts)
    "chennai-region": (12.15, 79.45, 13.30, 80.35),
    "chennai": (12.83, 80.10, 13.25, 80.35),
    "coimbatore": (10.90, 76.85, 11.15, 77.10),
    "madurai": (9.85, 78.00, 10.05, 78.20),
    "tiruchirappalli": (10.72, 78.60, 10.90, 78.78),
    "salem": (11.60, 78.08, 11.72, 78.22),
    "tirunelveli": (8.66, 77.66, 8.79, 77.78),
}


def build_query(bbox: Tuple[float, float, float, float]) -> str:
    s, w, n, e = bbox
    box = f"{s},{w},{n},{e}"
    return (
        "[out:json][timeout:60];("
        f'nwr["amenity"="police"]({box});'
        f'nwr["amenity"="hospital"]({box});'
        ");out center tags;"
    )


def parse_overpass(payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Turn an Overpass response into flat facility records (ways/relations use their centre)."""
    out: List[Dict[str, Any]] = []
    seen = set()
    for el in payload.get("elements", []):
        tags = el.get("tags", {})
        kind = {"police": "police", "hospital": "hospital"}.get(tags.get("amenity"))
        lat = el.get("lat", (el.get("center") or {}).get("lat"))
        lng = el.get("lon", (el.get("center") or {}).get("lon"))
        if kind is None or lat is None or lng is None:
            continue
        key = (el.get("type"), el.get("id"))
        if key in seen:
            continue
        seen.add(key)
        out.append(
            {
                "id": f"osm-{el.get('type', 'x')}-{el.get('id')}",
                "type": kind,
                "name": tags.get("name", ""),
                "latitude": float(lat),
                "longitude": float(lng),
            }
        )
    return out


def fetch(bbox: Tuple[float, float, float, float], url: str = OVERPASS_URL) -> List[Dict[str, Any]]:
    data = urllib.parse.urlencode({"data": build_query(bbox)}).encode()
    request = urllib.request.Request(url, data=data, headers={"User-Agent": "SafeRouteStudentProject/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return parse_overpass(json.loads(response.read().decode("utf-8")))


def _first(row: Dict[str, str], names: Tuple[str, ...]) -> str:
    lowered = {k.strip().lower(): v for k, v in row.items() if k}
    for name in names:
        if lowered.get(name):
            return lowered[name].strip()
    return ""


def import_csv(path: Path, kind: str) -> List[Dict[str, Any]]:
    """CSV with latitude/longitude columns (lat/lng/lon/x/y accepted) and an optional name column."""
    out: List[Dict[str, Any]] = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        for i, row in enumerate(csv.DictReader(handle)):
            try:
                lat = float(_first(row, ("latitude", "lat", "y")))
                lng = float(_first(row, ("longitude", "lng", "lon", "long", "x")))
            except ValueError:
                continue
            out.append({"id": f"file-{i:04d}", "type": kind, "name": _first(row, ("name", "station", "police station", "ps_name", "title")), "latitude": lat, "longitude": lng})
    return out


def import_kml(path: Path, kind: str) -> List[Dict[str, Any]]:
    """KML points: <Placemark><name>..</name><Point><coordinates>lng,lat[,alt]</coordinates>."""
    root = ET.parse(path).getroot()
    out: List[Dict[str, Any]] = []
    for i, placemark in enumerate(el for el in root.iter() if el.tag.endswith("Placemark")):
        name = next((c.text or "" for c in placemark if c.tag.endswith("name")), "").strip()
        coords = next((c.text for c in placemark.iter() if c.tag.endswith("coordinates") and c.text), None)
        if not coords:
            continue
        parts = coords.strip().split()[0].split(",")
        try:
            lng, lat = float(parts[0]), float(parts[1])
        except (ValueError, IndexError):
            continue
        out.append({"id": f"file-{i:04d}", "type": kind, "name": name, "latitude": lat, "longitude": lng})
    return out


def import_file(path: Path, kind: str) -> List[Dict[str, Any]]:
    if kind not in ("police", "hospital"):
        raise ValueError("--type must be police or hospital")
    suffix = path.suffix.lower()
    if suffix == ".csv":
        return import_csv(path, kind)
    if suffix in (".kml", ".xml"):
        return import_kml(path, kind)
    raise ValueError("Unsupported file type: use .csv or .kml")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    where = ap.add_mutually_exclusive_group(required=True)
    where.add_argument("--city", choices=sorted(CITY_BBOXES), help="use a preset city bounding box")
    where.add_argument("--bbox", help="south,west,north,east in degrees")
    where.add_argument("--from-file", type=Path, help="import an official .csv/.kml list instead of downloading")
    ap.add_argument("--type", default="police", choices=["police", "hospital"], help="what the imported file contains")
    ap.add_argument("--output", type=Path, default=config.FACILITIES_PATH)
    ap.add_argument("--append", action="store_true", help="add to the existing output file instead of replacing it")
    args = ap.parse_args()

    if args.from_file:
        records = import_file(args.from_file, args.type)
        source = f"imported from {args.from_file.name}"
    else:
        if args.city:
            s, w, n, e = CITY_BBOXES[args.city]
        else:
            s, w, n, e = (float(x) for x in args.bbox.split(","))
        if not (s < n and w < e):
            raise SystemExit("--bbox must be south,west,north,east with south<north and west<east")
        records = fetch((s, w, n, e))
        source = "OpenStreetMap (Overpass)"
    if args.append and args.output.exists():
        records = json.loads(args.output.read_text(encoding="utf-8")).get("facilities", []) + records
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"source": source, "facilities": records}, indent=2), encoding="utf-8")
    police = sum(1 for r in records if r["type"] == "police")
    print(f"Saved {len(records)} facilities ({police} police, {len(records) - police} hospitals) to {args.output}")


if __name__ == "__main__":
    main()
