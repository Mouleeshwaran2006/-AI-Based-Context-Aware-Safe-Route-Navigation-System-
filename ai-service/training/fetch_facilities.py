"""Download police stations and hospitals from OpenStreetMap (Overpass API, free).

    python -m training.fetch_facilities --bbox 12.90,80.10,13.25,80.35        # south,west,north,east

Keep the box to a city or district: Overpass refuses very large areas, and please be kind to the
public server (run it once and reuse the file). Data (c) OpenStreetMap contributors, ODbL.
"""

from __future__ import annotations

import argparse
import json
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Dict, List, Tuple

from app import config

OVERPASS_URL = "https://overpass-api.de/api/interpreter"

CITY_BBOXES = {
    "chennai": (12.82, 79.99, 13.28, 80.30),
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


def import_kml(path: Path, facility_type: str) -> List[Dict[str, Any]]:
    if facility_type not in {"police", "hospital"}:
        raise ValueError("--type must be police or hospital")
    root = ET.parse(path).getroot()
    records: List[Dict[str, Any]] = []
    seen = set()
    for placemark in root.iter():
        if not placemark.tag.endswith("Placemark"):
            continue
        name = ""
        coord_text = ""
        for child in placemark.iter():
            if child.tag.endswith("name") and child.text:
                name = child.text.strip()
            if child.tag.endswith("coordinates") and child.text:
                coord_text = child.text.strip()
        if not coord_text:
            continue
        first = coord_text.split()[0]
        parts = first.split(",")
        if len(parts) < 2:
            continue
        try:
            lng, lat = float(parts[0]), float(parts[1])
        except ValueError:
            continue
        key = (lat, lng)
        if key in seen:
            continue
        seen.add(key)
        records.append({
            "id": f"kml-{len(records) + 1}",
            "type": facility_type,
            "name": name,
            "latitude": lat,
            "longitude": lng,
        })
    return records


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", help="south,west,north,east in degrees")
    ap.add_argument("--city", choices=sorted(CITY_BBOXES), help="fetch facilities for a known city")
    ap.add_argument("--from-file", type=Path, help="import a KML file")
    ap.add_argument("--type", choices=["police", "hospital"], default="police", help="facility type for --from-file")
    ap.add_argument("--output", type=Path, default=config.FACILITIES_PATH)
    args = ap.parse_args()
    source_modes = sum(bool(x) for x in (args.bbox, args.city, args.from_file))
    if source_modes != 1:
        raise SystemExit("Use exactly one of --bbox, --city, or --from-file")

    if args.from_file:
        records = import_kml(args.from_file, args.type)
        source = f"KML: {args.from_file}"
    else:
        if args.city:
            bbox = CITY_BBOXES[args.city]
            source = f"OpenStreetMap (Overpass), city={args.city}"
        else:
            parts = [float(x) for x in args.bbox.split(",")]
            if len(parts) != 4:
                raise SystemExit("--bbox must be south,west,north,east")
            bbox = tuple(parts)
            source = "OpenStreetMap (Overpass)"
        s, w, n, e = bbox
        if not (s < n and w < e):
            raise SystemExit("--bbox must be south,west,north,east with south<north and west<east")
        records = fetch(bbox)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"source": source, "facilities": records}, indent=2), encoding="utf-8")
    police = sum(1 for r in records if r["type"] == "police")
    print(f"Saved {len(records)} facilities ({police} police, {len(records) - police} hospitals) to {args.output}")


if __name__ == "__main__":
    main()
