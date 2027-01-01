"""Shared helpers for building an incident dataset from news (feeds -> human review -> CSV).

Design rules (see docs/NEWS_DATA_GUIDE.md):
  * only publisher feeds (RSS/Atom), never page scraping; robots.txt is honoured
  * we keep headline + link + outlet + date, NOT article text
  * a human reads every article and confirms what happened, where and when
  * no names of victims or accused are ever recorded
"""

from __future__ import annotations

import csv
import hashlib
import json
import html
import re
import urllib.parse
import urllib.robotparser
import xml.etree.ElementTree as ET
from datetime import date, datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from app import config

# ----------------------------------------------------------------------------- classification
# (category, severity, sensitive, keywords). First matching rule wins. These only SUGGEST;
# the human reviewer decides.
CATEGORY_RULES: List[Tuple[str, int, bool, Tuple[str, ...]]] = [
    ("assault", 5, True, ("rape", "sexual assault", "sexually assaulted", "pocso", "gang-rape", "gangrape",
                          "பாலியல் வன்கொடுமை", "பாலியல் பலாத்காரம்", "பாலியல் வன்முறை")),
    ("assault", 5, False, ("acid attack", "ஆசிட்")),
    ("assault", 5, False, ("kidnap", "abduct")),
    ("harassment", 3, True, ("molest", "eve-teas", "eve teas", "outraging modesty", "sexual harass",
                             "பாலியல் தொல்லை", "பாலியல் சீண்டல்", "அத்துமீறல்")),
    ("harassment", 3, False, ("harass", "stalk", "பின்தொடர்ந்து")),
    ("chain_snatching", 3, False, ("chain snatch", "chain-snatch", "snatch",
                                   "செயின் பறிப்பு", "சங்கிலி பறிப்பு", "பறிப்பு")),
    ("chain_snatching", 3, False, ("robbery", "robbed", "mugging", "வழிப்பறி", "கொள்ளை")),
    ("assault", 4, False, ("assault", "attacked", "stabbed", "stabbing", "knife", "hacked",
                           "தாக்குதல்", "கத்திக்குத்து", "வெட்டி")),
    ("theft", 2, False, ("theft", "stolen", "pickpocket", "திருட்டு", "திருடி")),
]
RELEVANCE_KEYWORDS: Tuple[str, ...] = tuple(sorted({k for _c, _s, _x, kws in CATEGORY_RULES for k in kws}))
# Things that match the words above but are not street safety
EXCLUDE_KEYWORDS: Tuple[str, ...] = ("cyber", "online", "phishing", "digital arrest", "power theft",
                                     "electricity theft", "data theft", "identity theft")

ALLOWED_CATEGORIES = ("assault", "harassment", "chain_snatching", "theft", "crowded_theft",
                      "isolated_stretch", "poor_lighting", "unsafe_area", "other")


def suggest(text: str) -> Dict[str, Any]:
    """Suggested category / severity / sensitivity for a headline (a hint for the reviewer only)."""
    low = text.lower()
    matched = [k for k in RELEVANCE_KEYWORDS if k in low or k in text]
    if matched and any(x in low for x in EXCLUDE_KEYWORDS):
        return {"matched": [], "category": "", "severity": "", "sensitive": False, "excluded": True}
    if not matched:
        return {"matched": [], "category": "", "severity": "", "sensitive": False}
    for category, severity, sensitive, keywords in CATEGORY_RULES:
        if any(k in low or k in text for k in keywords):
            return {"matched": matched, "category": category, "severity": severity, "sensitive": sensitive}
    return {"matched": matched, "category": "", "severity": "", "sensitive": False}


# ----------------------------------------------------------------------------- gazetteer
def load_gazetteer(path: Path) -> List[Tuple[str, str]]:
    """Returns [(needle, canonical English name)] including Tamil spellings."""
    out: List[Tuple[str, str]] = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        lines = [line for line in handle if line.strip() and not line.lstrip().startswith("#")]
    for row in csv.DictReader(lines):
        name = (row.get("name") or "").strip()
        if not name:
            continue
        out.append((name.lower(), name))
        if (row.get("tamil") or "").strip():
            out.append((row["tamil"].strip(), name))
    out.sort(key=lambda pair: -len(pair[0]))  # longest first: "West Mambalam" before "Mambalam"
    return out


def find_area(text: str, gazetteer: List[Tuple[str, str]]) -> str:
    low = text.lower()
    for needle, canonical in gazetteer:
        if needle.isascii():
            if re.search(r"(?<![a-z])" + re.escape(needle) + r"(?![a-z])", low):
                return canonical
        elif needle in text:
            return canonical
    return ""


PLACE_PRECISION_M = {  # how uncertain "somewhere in this named place" is, by OpenStreetMap place type
    "hamlet": 500, "neighbourhood": 600, "quarter": 600, "village": 800, "suburb": 1000, "locality": 1000,
    "town": 2500, "city": 4000,
}
DEFAULT_PLACE_PRECISION_M = 1200


def load_region(name: str = "chennai-region", path: Path = Path("data/news/regions.json")) -> Dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))[name]


def default_gazetteer_path(folder: Path = Path("data/news")) -> Path:
    """The full OpenStreetMap-built gazetteer if you have made it, otherwise the small starter list."""
    full = folder / "gazetteer_chennai_region.csv"
    return full if full.exists() else folder / "gazetteer_chennai.csv"


def load_places(path: Path) -> Dict[str, Dict[str, Any]]:
    """canonical name -> {district, lat, lon, tamil, kind}. Rows without coordinates are still returned."""
    places: Dict[str, Dict[str, Any]] = {}
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        lines = [line for line in handle if line.strip() and not line.lstrip().startswith("#")]
    for row in csv.DictReader(lines):
        name = (row.get("name") or "").strip()
        if not name or name in places:
            continue
        try:
            lat, lng = float(row["lat"]), float(row["lon"])
        except (KeyError, TypeError, ValueError):
            lat = lng = None
        places[name] = {
            "district": (row.get("district") or "").strip(), "lat": lat, "lon": lng,
            "tamil": (row.get("tamil") or "").strip(), "kind": (row.get("kind") or "").strip(),
        }
    return places


def find_district(text: str, region: Dict[str, Any]) -> str:
    """Which of the region's districts does this text name? (English or Tamil alias)"""
    low = text.lower()
    for district, info in region["districts"].items():
        for alias in info["aliases"]:
            if alias.isascii():
                if re.search(r"(?<![a-z])" + re.escape(alias.lower()) + r"(?![a-z])", low):
                    return district
            elif alias in text:
                return district
    return ""


# ----------------------------------------------------------------------------- text / dedupe
_STOP = {"the", "a", "an", "in", "on", "at", "of", "to", "for", "and", "by", "with", "from", "after", "near", "held", "arrested", "police", "man", "woman", "chennai"}


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", value or ""))).strip()


def _stem(word: str) -> str:
    """Tiny English stemmer so snatch / snatched / snatching compare equal. Tamil words are left alone."""
    if word.isascii() and len(word) > 5:
        for suffix in ("ing", "ed", "es", "s"):
            if word.endswith(suffix) and len(word) - len(suffix) >= 4:
                return word[: -len(suffix)]
    return word


def title_tokens(title: str) -> frozenset:
    words = re.findall(r"[a-z0-9]+|[\u0B80-\u0BFF]+", title.lower())
    return frozenset(_stem(w) for w in words if w not in _STOP and len(w) > 2)


def near_duplicate(a: frozenset, b: frozenset, threshold: float = 0.75, min_shared: int = 3) -> bool:
    """Do two headlines probably describe the same story? Used only to FLAG, never to delete."""
    if not a or not b:
        return False
    shared = len(a & b)
    return shared >= min_shared and shared / min(len(a), len(b)) >= threshold


def candidate_id(url: str) -> str:
    return hashlib.sha1(url.encode("utf-8")).hexdigest()[:12]


# ----------------------------------------------------------------------------- feeds
def parse_datetime(text: Optional[str]) -> Optional[datetime]:
    if not text:
        return None
    text = text.strip()
    try:
        dt = parsedate_to_datetime(text)
    except (TypeError, ValueError):
        dt = None
    if dt is None:
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        except ValueError:
            return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_feed(xml_bytes: bytes) -> List[Dict[str, Any]]:
    """RSS 2.0, Atom (incl. YouTube channel feeds) and Google News feeds -> flat entries."""
    root = ET.fromstring(xml_bytes)
    entries: List[Dict[str, Any]] = []
    for node in root.iter():
        kind = _local(node.tag)
        if kind not in ("item", "entry"):
            continue
        fields: Dict[str, str] = {}
        link = ""
        for child in node:
            name = _local(child.tag)
            if name == "link":
                if kind == "entry":
                    if child.get("rel", "alternate") == "alternate" and child.get("href"):
                        link = link or child.get("href")
                elif child.text:
                    link = link or child.text.strip()
            elif name in ("title", "description", "summary", "pubDate", "published", "updated", "source") and name not in fields:
                fields[name] = (child.text or "").strip()
        published = parse_datetime(fields.get("pubDate") or fields.get("published") or fields.get("updated"))
        entries.append(
            {
                "title": clean_text(fields.get("title", "")),
                "link": link,
                "published": published,
                "summary": clean_text(fields.get("description") or fields.get("summary") or ""),
                "outlet_hint": clean_text(fields.get("source", "")),
            }
        )
    return entries


def parse_news_sitemap(xml_bytes: bytes) -> List[Dict[str, Any]]:
    """Google-News style sitemaps (<url><loc/><news:news>...). Many sites without RSS publish one; they list
    the last ~2 days of articles with title, date and publication name."""
    root = ET.fromstring(xml_bytes)
    entries: List[Dict[str, Any]] = []
    for url in (n for n in root.iter() if _local(n.tag) == "url"):
        loc, title, published, outlet = "", "", None, ""
        for node in url.iter():
            name = _local(node.tag)
            text = (node.text or "").strip()
            if name == "loc" and not loc:
                loc = text
            elif name == "title" and not title:
                title = clean_text(text)
            elif name == "publication_date" and published is None:
                published = parse_datetime(text)
            elif name == "name" and not outlet:
                outlet = clean_text(text)
        if loc and title:
            entries.append({"title": title, "link": loc, "published": published, "summary": "", "outlet_hint": outlet})
    return entries


def google_news_urls(query: str, start: date, end: date) -> List[str]:
    """One search feed per calendar month, so a long period can be backfilled in small windows."""
    urls: List[str] = []
    year, month = start.year, start.month
    while (year, month) <= (end.year, end.month):
        ny, nm = (year + 1, 1) if month == 12 else (year, month + 1)
        q = f"{query} after:{year:04d}-{month:02d}-01 before:{ny:04d}-{nm:02d}-01"
        urls.append("https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": "en-IN", "gl": "IN", "ceid": "IN:en"}))
        year, month = ny, nm
    return urls


# ----------------------------------------------------------------------------- polite fetching
def user_agent() -> str:
    import os
    return os.getenv("NEWS_USER_AGENT") or os.getenv("GEOCODER_USER_AGENT") or "SafeRouteResearch/1.0 (student project; set GEOCODER_USER_AGENT)"


class RobotsGate:
    """Honours robots.txt per host. If robots.txt is missing (4xx) fetching is allowed; if it cannot
    be read at all (network/5xx) we play safe and do not fetch."""

    def __init__(self, fetch_robots: Callable[[str], Tuple[int, str]]):
        self._fetch = fetch_robots
        self._cache: Dict[str, Optional[urllib.robotparser.RobotFileParser]] = {}

    def allowed(self, url: str, agent: str = "*") -> bool:
        parts = urllib.parse.urlsplit(url)
        host = f"{parts.scheme}://{parts.netloc}"
        if host not in self._cache:
            try:
                status, body = self._fetch(f"{host}/robots.txt")
            except Exception:
                self._cache[host] = None
            else:
                parser = urllib.robotparser.RobotFileParser()
                if status == 200:
                    parser.parse(body.splitlines())
                    self._cache[host] = parser
                elif 400 <= status < 500:
                    parser.parse([])  # no robots.txt: everything allowed
                    self._cache[host] = parser
                else:
                    self._cache[host] = None
        parser = self._cache[host]
        return bool(parser and parser.can_fetch(agent, url))


# ----------------------------------------------------------------------------- csv helpers
def read_rows(path: Path) -> List[Dict[str, str]]:
    if not path.exists():
        return []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def write_rows(path: Path, rows: List[Dict[str, Any]], fieldnames: List[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)
