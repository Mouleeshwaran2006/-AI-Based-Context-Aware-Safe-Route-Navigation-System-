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
from pathlib import Path
from typing import Any, Dict, List, Tuple

from app import config

OVERPASS_URL = "https://overpass-api.de/api/interpreter"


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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", required=True, help="south,west,north,east in degrees")
    ap.add_argument("--output", type=Path, default=config.FACILITIES_PATH)
    args = ap.parse_args()
    s, w, n, e = (float(x) for x in args.bbox.split(","))
    if not (s < n and w < e):
        raise SystemExit("--bbox must be south,west,north,east with south<north and west<east")
    records = fetch((s, w, n, e))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"source": "OpenStreetMap (Overpass)", "facilities": records}, indent=2), encoding="utf-8")
    police = sum(1 for r in records if r["type"] == "police")
    print(f"Saved {len(records)} facilities ({police} police, {len(records) - police} hospitals) to {args.output}")


if __name__ == "__main__":
    main()
