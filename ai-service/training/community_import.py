"""Turn community form answers into review-sheet rows (the permitted alternative to scraping social media).

    python -m training.community_import --input form_responses.csv

Why: social platforms (X, Facebook, Instagram, WhatsApp, Telegram, Reddit) forbid automated collection, hold
personal data and unverified accusations, and many groups are private. People who WANT to report an incident
can instead fill a Google Form (or use the app). Share the form in college/community groups.
Rules enforced here: only responses with consent are imported; the free-text "details" answer is NEVER copied
(it can contain names and phone numbers); every row still goes through the same human review before it counts.
See docs/NEWS_DATA_GUIDE.md for the form's questions.
"""

from __future__ import annotations

import argparse
import hashlib
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional

from training.news_collect import COLUMNS
from training.news_common import read_rows, suggest, write_rows

ALIASES = {
    "timestamp": ("timestamp",),
    "what": ("what happened", "type of incident", "incident type", "category"),
    "date": ("when did it happen", "incident date", "date"),
    "time": ("time of day", "time"),
    "area": ("area", "locality", "neighbourhood"),
    "road": ("road or landmark", "landmark", "road"),
    "consent": ("consent", "i agree", "i confirm"),
}
FORM_CATEGORIES = [  # (words in the form option, category, severity, sensitive)
    (("snatch",), "chain_snatching", 3, False),
    (("harass", "stalk", "molest", "eve"), "harassment", 3, True),
    (("attack", "robb", "assault", "weapon", "physical"), "assault", 4, False),
    (("theft", "pickpocket", "stolen"), "theft", 2, False),
    (("light", "dark", "isolated", "deserted"), "isolated_stretch", 2, False),
]


def pick(row: Dict[str, str], field: str) -> str:
    """Find a form answer by its question text. Short aliases (date, time, area, road) must match the whole
    header, so "Time" never grabs the "Timestamp" column; longer aliases may appear inside the header."""
    for header, value in row.items():
        h = (header or "").strip().lower()
        if any(h == alias or (len(alias) > 4 and alias in h) for alias in ALIASES[field]):
            return (value or "").strip()
    return ""


def has_consent(answer: str) -> bool:
    a = answer.strip().lower()
    if not a or " not " in f" {a} " or a.startswith("no"):
        return False
    return a.startswith("yes") or "i agree" in a or "i consent" in a or a in ("agree", "true", "i confirm")


def classify(text: str):
    low = text.lower()
    for words, category, severity, sensitive in FORM_CATEGORIES:
        if any(w in low for w in words):
            return category, severity, sensitive
    hint = suggest(text)
    return hint["category"] or "other", hint["severity"] or 2, hint["sensitive"]


def parse_date(text: str) -> Optional[str]:
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%d %B %Y"):
        try:
            return datetime.strptime(text.strip(), fmt).date().isoformat()
        except ValueError:
            continue
    return None


def convert(responses: List[Dict[str, str]], existing_ids: set) -> Dict[str, object]:
    rows, skipped_consent, skipped_other = [], 0, 0
    for r in responses:
        if not has_consent(pick(r, "consent")):
            skipped_consent += 1
            continue
        category, severity, sensitive = classify(pick(r, "what"))
        when = parse_date(pick(r, "date")) or parse_date(pick(r, "timestamp").split(" ")[0])
        area = pick(r, "area")
        if not when or not area:
            skipped_other += 1
            continue
        rid = hashlib.sha1(f"{pick(r, 'timestamp')}|{area}|{when}|{category}".encode()).hexdigest()[:12]
        if rid in existing_ids:
            continue
        rows.append({
            "id": rid, "outlet": "Community report", "feed": "Community form", "url": f"community:{rid}",
            "published": when, "title": f"Community report: {category.replace('_', ' ')} in {area}",
            "matched": "community", "suggested_category": category, "suggested_severity": severity,
            "suggested_area": area, "suggested_sensitive": "yes" if sensitive else "",
            # prefilled from the form so the reviewer only has to confirm (include stays blank on purpose)
            "category": category, "severity": severity, "incident_date": when, "time_of_day": pick(r, "time"),
            "area": area, "road_or_landmark": pick(r, "road"), "notes": "from community form (free text not imported)",
        })
    return {"rows": rows, "skipped_no_consent": skipped_consent, "skipped_incomplete": skipped_other}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", required=True, type=Path)
    ap.add_argument("--output", type=Path, default=Path("data/news/candidates.csv"))
    args = ap.parse_args()
    existing = read_rows(args.output)
    result = convert(read_rows(args.input), {r["id"] for r in existing})
    merged = existing + result["rows"]
    for row in merged:
        for column in COLUMNS:
            row.setdefault(column, "")
    write_rows(args.output, merged, COLUMNS)
    print(f"{len(result['rows'])} response(s) added for review; skipped {result['skipped_no_consent']} without consent, "
          f"{result['skipped_incomplete']} incomplete. Free-text answers were not copied.")


if __name__ == "__main__":
    main()
