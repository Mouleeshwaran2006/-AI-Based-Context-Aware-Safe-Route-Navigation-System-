"""Step 2 of 2: turn the HUMAN-REVIEWED candidate sheet into data/processed/incidents.csv.

    python -m training.news_build --from 2025-01-01 --to 2026-12-31

Only rows with include = yes are used. For each one the tool
  * checks category, severity and that the incident date is inside the window
  * finds a location at the precision that is actually known:
        point  (reviewer typed lat/lon)            ~150 m
        road   (road or landmark + area geocoded)  ~400 m
        area   (area name geocoded)                ~1200 m
    The model widens its influence for vague locations, so nothing is made to look more exact than it is.
  * protects sensitive reports (sexual violence / molestation): area level only, no road, no coordinates
  * merges the same incident reported by several outlets (more outlets = higher trust)
  * writes the dataset, a rejected-rows file explaining every refusal, and a dataset card
    (incidents.csv.meta.json) so the app and your report state exactly what this data is.
Place lookups use OpenStreetMap's Nominatim (cached, 1 request/second, identifying User-Agent).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import time
import urllib.parse
import urllib.request
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from app import config
from app.data_loader import DEFAULT_SEVERITY, SLOT_CENTER_HOUR
from app.geo import haversine_m, valid_coordinate
from training.fetch_facilities import CITY_BBOXES
from training.news_common import (
    ALLOWED_CATEGORIES,
    DEFAULT_PLACE_PRECISION_M,
    PLACE_PRECISION_M,
    default_gazetteer_path,
    load_places,
    load_region,
    read_rows,
    user_agent,
    write_rows,
)

PRECISION_M = {"point": 150.0, "road": 400.0, "area": 1200.0}
MERGE_WITHIN_DAYS = 2
SENSITIVE_MIN_PRECISION = 1200.0  # sexual-violence reports are never placed more precisely than this
Geocoder = Callable[[str], Optional[Tuple[float, float]]]


class GeocodeUnavailable(RuntimeError):
    """The place-lookup service could not be reached. This is NOT the same as "place not found"."""

OUT_COLUMNS = ["id", "latitude", "longitude", "category", "severity", "timestamp", "hour", "area", "district", "road_name",
               "incident_type", "safety_notes", "trust", "precision_m", "source_url", "outlets", "report_count"]
REJECT_COLUMNS = ["id", "url", "reason"]


# ----------------------------------------------------------------------------- geocoding
def make_nominatim_geocoder(cache_path: Path, bbox: Tuple[float, float, float, float], min_interval: float = 1.1) -> Geocoder:
    south, west, north, east = bbox
    cache: Dict[str, Optional[List[float]]] = {}
    if cache_path.exists():
        cache = json.loads(cache_path.read_text(encoding="utf-8"))
    last = [0.0]

    def geocode(query: str) -> Optional[Tuple[float, float]]:
        key = re.sub(r"\s+", " ", query.strip().lower())
        if key in cache:
            hit = cache[key]
            return (hit[0], hit[1]) if hit else None
        wait = min_interval - (time.monotonic() - last[0])
        if wait > 0:
            time.sleep(wait)
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": query, "format": "jsonv2", "limit": 1, "countrycodes": "in",
             "viewbox": f"{west},{north},{east},{south}", "bounded": 1}
        )
        request = urllib.request.Request(url, headers={"User-Agent": user_agent()})
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                data = json.loads(response.read().decode("utf-8"))
        except Exception as error:
            # Not cached, and not reported as "place not found": the build must stop instead
            raise GeocodeUnavailable(f"Could not reach the address lookup service ({type(error).__name__}).") from error
        last[0] = time.monotonic()
        point = (float(data[0]["lat"]), float(data[0]["lon"])) if data else None
        cache[key] = list(point) if point else None
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=0), encoding="utf-8")
        return point

    return geocode


# ----------------------------------------------------------------------------- parsing
def parse_hour(text: str) -> Optional[int]:
    raw = (text or "").strip().lower()
    if not raw:
        return None
    slot = raw.replace(" ", "_")
    if slot in SLOT_CENTER_HOUR:
        return int(SLOT_CENTER_HOUR[slot]) % 24
    t = raw.replace(" ", "").replace(".", "")  # "9 pm", "9pm", "9 p.m." are all fine
    m = re.fullmatch(r"(\d{1,2})(?::(\d{2}))?(am|pm)?", t)
    if not m:
        return None
    hour = int(m.group(1))
    if m.group(3) == "pm" and hour < 12:
        hour += 12
    if m.group(3) == "am" and hour == 12:
        hour = 0
    return hour if 0 <= hour <= 23 else None


def parse_float(text: str) -> Optional[float]:
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def in_bbox(lat: float, lng: float, bbox: Tuple[float, float, float, float]) -> bool:
    s, w, n, e = bbox
    return s <= lat <= n and w <= lng <= e


def is_yes(value: str) -> bool:
    return (value or "").strip().lower() in ("yes", "y", "true", "1")


# ----------------------------------------------------------------------------- core
def nearest_district(places: Dict[str, Dict[str, Any]], lat: float, lng: float, within_m: float = 6000.0) -> str:
    best, best_d = "", within_m
    for info in places.values():
        if info["lat"] is None or not info["district"]:
            continue
        d = float(haversine_m(lat, lng, info["lat"], info["lon"]))
        if d < best_d:
            best, best_d = info["district"], d
    return best


def resolve_location(row: Dict[str, str], city: str, bbox, geocode: Geocoder, sensitive: bool,
                     places: Optional[Dict[str, Dict[str, Any]]] = None, allow_unlisted: bool = False,
                     allowed_districts: Optional[List[str]] = None):
    """Returns (lat, lng, level, precision_m, district), or (None, None, reason, None, None).

    With a gazetteer (`places`) an area must be a known place of the project's districts. Its coordinates come
    from the gazetteer and its precision from the kind of place (a village is tighter than a town)."""
    area = (row.get("area") or "").strip()
    road = (row.get("road_or_landmark") or "").strip()
    lookup = {name.lower(): (name, info) for name, info in places.items()} if places else {}
    known = lookup.get(area.lower()) if area else None
    district = ""

    if places is not None and area and not known and not allow_unlisted:
        return None, None, f"area '{area}' is not in the gazetteer (check the spelling, or add it to the gazetteer file)", None, None
    if known:
        district = known[1]["district"]
        if allowed_districts and district and district not in allowed_districts:
            return None, None, f"'{area}' is in {district} district, outside this project's districts", None, None

    area_point, area_precision = None, PRECISION_M["area"]
    if known and known[1]["lat"] is not None:
        area_point = (known[1]["lat"], known[1]["lon"])
        area_precision = float(PLACE_PRECISION_M.get(known[1]["kind"], DEFAULT_PLACE_PRECISION_M))
    elif area:
        guess = geocode(f"{area}, {city}")
        if guess and in_bbox(*guess, bbox):
            area_point = guess

    if sensitive:
        if not area:
            return None, None, "sensitive report: an area name is required (exact places are never recorded)", None, None
        if area_point:
            return area_point[0], area_point[1], "area", max(area_precision, SENSITIVE_MIN_PRECISION), district
        return None, None, f"could not place area '{area}' inside {city}", None, None

    lat, lng = parse_float(row.get("lat", "")), parse_float(row.get("lon", ""))
    if lat is not None and lng is not None:
        if valid_coordinate(lat, lng) and in_bbox(lat, lng, bbox):
            return lat, lng, "point", PRECISION_M["point"], district or (nearest_district(places, lat, lng) if places else "")
        return None, None, "lat/lon is outside the project area", None, None

    if road:
        point = geocode(f"{road}, {area}, {city}" if area else f"{road}, {city}")
        if point and in_bbox(*point, bbox) and (area_point is None or haversine_m(*point, *area_point) <= 4000):
            return point[0], point[1], "road", PRECISION_M["road"], district or (nearest_district(places, *point) if places else "")
    if area_point:
        return area_point[0], area_point[1], "area", area_precision, district
    return None, None, "could not find the place (write an area name from the gazetteer or give lat/lon)", None, None


def trust_for(outlet_count: int) -> float:
    # Media reports are unverified; independent confirmation by more outlets raises confidence a little
    return {1: 0.6, 2: 0.8}.get(outlet_count, 0.9)


def build(
    rows: List[Dict[str, str]],
    start: date,
    end: date,
    city: str,
    bbox: Tuple[float, float, float, float],
    geocode: Geocoder,
    places: Optional[Dict[str, Dict[str, Any]]] = None,
    allowed_districts: Optional[List[str]] = None,
    allow_unlisted: bool = False,
    label: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, str]], Dict[str, Any]]:
    accepted: List[Dict[str, Any]] = []
    rejected: List[Dict[str, str]] = []
    from_publication = 0
    reviewed = [r for r in rows if is_yes(r.get("include", ""))]

    for row in reviewed:
        def reject(reason: str) -> None:
            rejected.append({"id": row.get("id", ""), "url": row.get("url", ""), "reason": reason})

        category = (row.get("category") or "").strip().lower()
        if category not in ALLOWED_CATEGORIES:
            reject(f"category must be one of: {', '.join(ALLOWED_CATEGORIES)}")
            continue
        try:
            severity = int(float(row.get("severity") or DEFAULT_SEVERITY.get(category, 2)))
        except ValueError:
            reject("severity must be a number from 1 to 5")
            continue
        severity = max(1, min(5, severity))

        raw_date = (row.get("incident_date") or "").strip()
        try:
            when = date.fromisoformat(raw_date) if raw_date else date.fromisoformat(row.get("published", ""))
            if not raw_date:
                from_publication += 1
        except ValueError:
            reject("incident_date must look like 2025-03-14")
            continue
        if not (start <= when <= end):
            reject(f"incident date {when} is outside {start} to {end}")
            continue

        sensitive = is_yes(row.get("sensitive", "")) or (
            (row.get("sensitive") or "").strip() == "" and is_yes(row.get("suggested_sensitive", ""))
        )
        lat, lng, level_or_reason, precision_m, district = resolve_location(
            row, city, bbox, geocode, sensitive, places, allow_unlisted, allowed_districts
        )
        if lat is None:
            reject(level_or_reason)
            continue

        accepted.append(
            {
                "category": category, "severity": severity, "date": when, "hour": parse_hour(row.get("time_of_day", "")),
                "area": (row.get("area") or "").strip(), "road": (row.get("road_or_landmark") or "").strip(),
                "lat": lat, "lng": lng, "level": level_or_reason, "precision": precision_m, "district": district, "sensitive": sensitive,
                "outlet": (row.get("outlet") or "").strip(), "url": row.get("url", ""),
            }
        )

    # merge the same incident reported more than once (same category, same place, dates within 2 days)
    accepted.sort(key=lambda a: (a["category"], a["area"].lower() or f"{a['lat']:.2f},{a['lng']:.2f}", a["date"]))
    clusters: List[List[Dict[str, Any]]] = []
    for item in accepted:
        key = (item["category"], item["area"].lower() or f"{item['lat']:.2f},{item['lng']:.2f}")
        last = clusters[-1] if clusters else None
        if last and (last[0]["category"], last[0]["area"].lower() or f"{last[0]['lat']:.2f},{last[0]['lng']:.2f}") == key \
                and abs((item["date"] - last[0]["date"]).days) <= MERGE_WITHIN_DAYS:
            last.append(item)
        else:
            clusters.append([item])

    records: List[Dict[str, Any]] = []
    for group in clusters:
        best = min(group, key=lambda g: g["precision"])  # most precise report in the group
        first = min(group, key=lambda g: g["date"])
        outlets = sorted({g["outlet"] for g in group if g["outlet"]})
        hour = next((g["hour"] for g in group if g["hour"] is not None), None)
        precision = best["precision"]
        sensitive = any(g["sensitive"] for g in group)
        label = first["category"].replace("_", " ")
        digest = hashlib.sha1(f"{first['category']}|{first['area']}|{first['date']}|{best['lat']:.4f}".encode()).hexdigest()[:10]
        records.append(
            {
                "id": f"news-{digest}",
                "latitude": round(best["lat"], 5), "longitude": round(best["lng"], 5),
                "category": first["category"], "severity": max(g["severity"] for g in group),
                "timestamp": f"{first['date']} {hour:02d}:00:00" if hour is not None else str(first["date"]),
                "hour": "" if hour is None else hour,
                "area": first["area"], "district": best["district"] or first["district"],
                "road_name": "" if (sensitive or best["level"] == "area") else best["road"],
                "incident_type": label.capitalize(),
                "safety_notes": f"Media-reported ({len(group)} report{'s' if len(group) > 1 else ''}); location approximate (~{int(precision)} m).",
                "trust": trust_for(max(1, len(outlets))), "precision_m": int(precision),
                "source_url": group[0]["url"], "outlets": "|".join(outlets), "report_count": len(group),
            }
        )
    records.sort(key=lambda r: r["timestamp"])

    card = {
        "name": f"Media-reported incidents ({label or city.title()}, {start.year}-{end.year})",
        "basis": "media_reports",
        "verified": False,
        "description": "Incidents reported in local news, each read and confirmed by a person; locations are approximate.",
        "method": "Publisher RSS feeds -> headline filter -> human review of every article -> geocoding with OpenStreetMap -> duplicate merge.",
        "dateFrom": str(start), "dateTo": str(end),
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": {
            "reviewedYes": len(reviewed), "accepted": len(accepted), "rejected": len(rejected),
            "incidents": len(records), "mergedAway": len(accepted) - len(records),
            "datesTakenFromPublication": from_publication,
        },
        "outlets": dict(Counter(o for r in records for o in r["outlets"].split("|") if o)),
        "byCategory": dict(Counter(r["category"] for r in records)),
        "byDistrict": dict(Counter(r["district"] or "(unknown)" for r in records)),
        "byMonth": dict(sorted(Counter(str(r["timestamp"])[:7] for r in records).items())),
        "byLocationPrecision": dict(Counter(int(r["precision_m"]) for r in records)),
        "caveats": [
            "Only crimes that were reported to police AND covered by the media appear here; most crime is missing.",
            "Coverage favours serious or unusual incidents and some areas more than others.",
            "Locations are approximate; sensitive reports are placed at area level only.",
            "No names of victims or accused are recorded.",
        ],
    }
    return records, rejected, card


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", type=Path, default=Path("data/news/candidates.csv"))
    ap.add_argument("--output", type=Path, default=config.INCIDENTS_PATH)
    ap.add_argument("--rejected", type=Path, default=Path("data/news/rejected.csv"))
    ap.add_argument("--geocode-cache", type=Path, default=Path("data/news/geocode_cache.json"))
    ap.add_argument("--region", default="chennai-region", help="area defined in data/news/regions.json")
    ap.add_argument("--gazetteer", type=Path, default=default_gazetteer_path())
    ap.add_argument("--allow-unlisted", action="store_true", help="accept area names missing from the gazetteer (looked up on OpenStreetMap, district unverified)")
    ap.add_argument("--from", dest="start", default="2025-01-01")
    ap.add_argument("--to", dest="end", default="2026-12-31")
    ap.add_argument("--force", action="store_true", help="overwrite an existing incidents.csv that was not built by this tool")
    args = ap.parse_args()

    card_path = Path(str(args.output) + ".meta.json")
    if args.output.exists() and not args.force:
        existing_basis = None
        if card_path.exists():
            try:
                existing_basis = json.loads(card_path.read_text(encoding="utf-8")).get("basis")
            except json.JSONDecodeError:
                pass
        if existing_basis != "media_reports":
            raise SystemExit(f"{args.output} already exists and was not built by this tool. Use --output elsewhere or --force.")

    region = load_region(args.region)
    bbox = tuple(region["bbox"])
    places = load_places(args.gazetteer)
    rows = read_rows(args.input)
    if not rows:
        raise SystemExit(f"No candidates in {args.input}. Run: python -m training.news_collect")
    geocode = make_nominatim_geocoder(args.geocode_cache, bbox)
    try:
        records, rejected, card = build(
            rows, date.fromisoformat(args.start), date.fromisoformat(args.end), "Tamil Nadu", bbox, geocode,
            places=places, allowed_districts=list(region["districts"]), allow_unlisted=args.allow_unlisted, label=region["label"],
        )
    except GeocodeUnavailable as error:
        raise SystemExit(f"{error}\nNothing was written. Check your internet connection and run the command again (lookups already done are cached).")

    write_rows(args.output, records, OUT_COLUMNS)
    card_path.write_text(json.dumps(card, indent=2, ensure_ascii=False), encoding="utf-8")
    write_rows(args.rejected, rejected, REJECT_COLUMNS)
    print(json.dumps({k: card[k] for k in ("counts", "outlets", "byDistrict", "byCategory", "byMonth", "byLocationPrecision")}, indent=2))
    print(f"\nWrote {len(records)} incidents to {args.output} (+ dataset card). {len(rejected)} reviewed row(s) were refused: see {args.rejected}")
    print("Restart the AI service, then check GET /model-info.")


if __name__ == "__main__":
    main()
