"""Step 1 of 2: collect CANDIDATE news items from publisher feeds into a review sheet.

    python -m training.news_collect --from 2025-01-01 --to 2026-12-31

What it does
  * reads the feeds in data/news/feeds.json (RSS/Atom, YouTube channel feeds, optional Google News search)
  * keeps items published inside the date window whose headline looks relevant (English + Tamil keywords)
  * removes duplicates (same link, or a near-identical headline from another outlet)
  * APPENDS them to data/news/candidates.csv with suggested category / area (hints only)

It never overwrites what a reviewer already typed. It stores the headline, link, outlet and date, not the
article text. A person then reads each article and fills the review columns (see docs/NEWS_DATA_GUIDE.md).
Feeds only show recent items, so run this regularly (daily/weekly) to build up history, and use the
optional month-by-month backfill for earlier months.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from training.news_common import (
    RobotsGate,
    candidate_id,
    find_area,
    google_news_urls,
    load_gazetteer,
    near_duplicate,
    parse_feed,
    read_rows,
    suggest,
    title_tokens,
    user_agent,
    write_rows,
)

SUGGESTED = ["suggested_category", "suggested_severity", "suggested_area", "suggested_sensitive"]
SYSTEM_COLUMNS = ["id", "outlet", "feed", "url", "published", "title", "matched"] + SUGGESTED + ["possible_duplicate_of"]
REVIEW_COLUMNS = ["include", "category", "severity", "incident_date", "time_of_day", "area",
                  "road_or_landmark", "lat", "lon", "sensitive", "notes"]
COLUMNS = SYSTEM_COLUMNS + REVIEW_COLUMNS


def _as_date(text: str) -> Optional[date]:
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def http_get(url: str, timeout: int = 25) -> Tuple[int, bytes]:
    request = urllib.request.Request(url, headers={"User-Agent": user_agent(), "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, b""


def expand_feeds(feeds: List[Dict[str, Any]], start: date, end: date) -> List[Dict[str, Any]]:
    """google_news entries become one feed per month; disabled entries are skipped."""
    out: List[Dict[str, Any]] = []
    for feed in feeds:
        if not feed.get("enabled", True):
            continue
        if feed.get("type") == "google_news":
            for url in google_news_urls(feed["query"], start, end):
                out.append({**feed, "url": url, "name": f"{feed['name']} ({url.split('after%3A')[1][:7]})"})
        else:
            out.append(feed)
    return out


def collect(
    feeds: List[Dict[str, Any]],
    start: date,
    end: date,
    existing: List[Dict[str, str]],
    gazetteer: List[Tuple[str, str]],
    fetch: Callable[[str], Tuple[int, bytes]] = http_get,
    robots_ok: Optional[Callable[[str], bool]] = None,
    delay: float = 0.0,
    log: Callable[[str], None] = lambda message: None,
) -> List[Dict[str, Any]]:
    """Returns NEW candidate rows (existing rows are untouched)."""
    seen_urls = {row["url"] for row in existing}
    # (tokens, id, publication date) of everything already in the sheet, for the "possible duplicate" hint
    seen_titles = [
        (title_tokens(row.get("title", "")), row.get("id", ""), _as_date(row.get("published", "")))
        for row in existing
    ]
    new_rows: List[Dict[str, Any]] = []

    for index, feed in enumerate(expand_feeds(feeds, start, end)):
        url = feed["url"]
        if robots_ok is not None and not robots_ok(url):
            log(f"SKIPPED (robots.txt does not allow it): {feed['name']}")
            continue
        try:
            status, body = fetch(url)
            if status != 200:
                log(f"SKIPPED (HTTP {status}): {feed['name']}")
                continue
            entries = parse_feed(body)
        except Exception as error:  # a broken feed must not stop the others
            log(f"SKIPPED ({type(error).__name__}: {error}): {feed['name']}")
            continue

        kept = 0
        for entry in entries:
            published = entry["published"]
            if not entry["link"] or not entry["title"] or published is None:
                continue
            if not (start <= published.astimezone(timezone.utc).date() <= end):
                continue
            hint = suggest(entry["title"] + " " + entry["summary"])
            if not hint["matched"] or entry["link"] in seen_urls:
                continue
            tokens = title_tokens(entry["title"])
            pub_date = published.astimezone(timezone.utc).date()
            row_id = candidate_id(entry["link"])
            # Never delete a candidate because it looks like another one: two snatchings in one area on
            # the same day are two incidents. Flag it, and let the reviewer (and the build step) decide.
            twin = next(
                (other_id for other_tokens, other_id, other_date in seen_titles
                 if other_date and abs((pub_date - other_date).days) <= 3 and near_duplicate(tokens, other_tokens)),
                "",
            )
            seen_urls.add(entry["link"])
            seen_titles.append((tokens, row_id, pub_date))
            new_rows.append(
                {
                    "id": row_id,
                    "possible_duplicate_of": twin,
                    "outlet": feed.get("outlet") or entry["outlet_hint"],
                    "feed": feed["name"],
                    "url": entry["link"],
                    "published": published.astimezone(timezone.utc).strftime("%Y-%m-%d"),
                    "title": entry["title"],
                    "matched": ";".join(hint["matched"][:4]),
                    "suggested_category": hint["category"],
                    "suggested_severity": hint["severity"],
                    "suggested_area": find_area(entry["title"] + " " + entry["summary"], gazetteer),
                    "suggested_sensitive": "yes" if hint["sensitive"] else "",
                }
            )
            kept += 1
        log(f"{feed['name']}: {len(entries)} items, {kept} new candidate(s)")
        if delay and index < len(feeds) - 1:
            time.sleep(delay)
    return new_rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--feeds", type=Path, default=Path("data/news/feeds.json"))
    ap.add_argument("--gazetteer", type=Path, default=Path("data/news/gazetteer_chennai.csv"))
    ap.add_argument("--output", type=Path, default=Path("data/news/candidates.csv"))
    ap.add_argument("--from", dest="start", default="2025-01-01", help="earliest publication date (YYYY-MM-DD)")
    ap.add_argument("--to", dest="end", default="2026-12-31", help="latest publication date (YYYY-MM-DD)")
    ap.add_argument("--delay", type=float, default=3.0, help="seconds to wait between feeds (be polite)")
    args = ap.parse_args()

    start = date.fromisoformat(args.start)
    end = date.fromisoformat(args.end)
    feeds = json.loads(args.feeds.read_text(encoding="utf-8"))["feeds"]
    gazetteer = load_gazetteer(args.gazetteer)
    existing = read_rows(args.output)

    def fetch_robots(url: str) -> Tuple[int, str]:
        status, body = http_get(url, timeout=15)
        return status, body.decode("utf-8", "replace")

    gate = RobotsGate(fetch_robots)
    new_rows = collect(feeds, start, end, existing, gazetteer, robots_ok=gate.allowed, delay=args.delay, log=print)

    merged = existing + new_rows
    for row in merged:
        for column in COLUMNS:
            row.setdefault(column, "")
    write_rows(args.output, merged, COLUMNS)
    print(f"\n{len(new_rows)} new candidate(s) added; {len(merged)} in {args.output}")
    print("Next: read each article, fill the review columns (docs/NEWS_DATA_GUIDE.md), then run training.news_build.")


if __name__ == "__main__":
    main()
