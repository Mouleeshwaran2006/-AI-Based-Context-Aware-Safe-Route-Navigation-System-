"""Step 1 of 2: collect CANDIDATE news items from publisher feeds into a review sheet.

    python -m training.news_collect --from 2025-01-01 --to 2026-12-31

What it does
  * reads the feeds in data/news/feeds.json (RSS/Atom, YouTube channel feeds, optional Google News search)
  * keeps items published inside the date window whose headline looks relevant (English + Tamil keywords)
  * removes duplicates (same link, or a near-identical headline from another outlet)
  * APPENDS them to data/news/candidates.csv with suggested category / area (hints only)

It never overwrites what a reviewer already typed. It stores the headline, link, outlet and date, not the
article text. A person then reads each article and fills the review columns (see docs/NEWS_DATA_GUIDE.md).
Live feeds only show recent items. Use --wayback to read archived feed copies for earlier dates, or
--backfill to enable the optional month-by-month Google News searches. See docs/NEWS_DATA_GUIDE.md.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from training.news_common import (
    RobotsGate,
    default_gazetteer_path,
    find_district,
    load_places,
    load_region,
    parse_news_sitemap,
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

SUGGESTED = ["suggested_category", "suggested_severity", "suggested_area", "suggested_district", "suggested_sensitive"]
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


CDX_URL = "https://web.archive.org/cdx/search/cdx"


def wayback_snapshots(
    feed: Dict[str, Any],
    start: date,
    end: date,
    fetch: Callable[[str], Tuple[int, bytes]],
    step_days: int = 2,
    max_snapshots: int = 300,
) -> List[Dict[str, Any]]:
    """Saved copies of a publisher feed from the Internet Archive, one per `step_days`, as feeds to read.

    A live feed only shows the latest stories; the archive keeps copies of the feed itself, so reading them
    brings back the headlines that were on it in 2025-2026. The collector still applies the same date window,
    keyword filter, review step and robots.txt check (against the publisher's address)."""
    if step_days < 1:
        raise ValueError("step_days must be at least 1")
    if max_snapshots < 1:
        raise ValueError("max_snapshots must be at least 1")

    query = urllib.parse.urlencode({
        "url": feed["url"], "from": str(start.year), "to": str(end.year), "output": "json",
        "fl": "timestamp,statuscode", "filter": "statuscode:200", "collapse": "timestamp:8", "limit": "4000",
    })
    status, body = fetch(f"{CDX_URL}?{query}")
    if status != 200 or not body.strip():
        raise RuntimeError(f"Internet Archive index returned HTTP {status}")
    rows = json.loads(body.decode("utf-8"))[1:]  # first row is the header
    picked: List[Dict[str, Any]] = []
    last_day: Optional[date] = None
    for timestamp, _status in rows:
        day = date(int(timestamp[:4]), int(timestamp[4:6]), int(timestamp[6:8]))
        if not (start <= day <= end) or (last_day and (day - last_day).days < step_days):
            continue
        last_day = day
        picked.append({**feed, "name": f"{feed['name']} [archive {day}]", "origin_url": feed["url"],
                       "url": f"https://web.archive.org/web/{timestamp}id_/{feed['url']}", "type": "rss"})
        if len(picked) >= max_snapshots:
            break
    return picked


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
    region: Optional[Dict[str, Any]] = None,
    places: Optional[Dict[str, Dict[str, Any]]] = None,
    stats: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """Returns NEW candidate rows (existing rows are untouched).

    With a region, feeds marked scope "state" (statewide news) only keep items that name a place or district
    of the region; "local" feeds (city editions) keep everything relevant."""
    seen_urls = {row["url"] for row in existing}
    # (tokens, id, publication date) of everything already in the sheet, for the "possible duplicate" hint
    seen_titles = [
        (title_tokens(row.get("title", "")), row.get("id", ""), _as_date(row.get("published", "")))
        for row in existing
    ]
    new_rows: List[Dict[str, Any]] = []

    for index, feed in enumerate(expand_feeds(feeds, start, end)):
        url = feed["url"]
        # archived copies are checked against the PUBLISHER's address, not the archive's
        if robots_ok is not None and not robots_ok(feed.get("origin_url", url)):
            log(f"SKIPPED (robots.txt does not allow it): {feed['name']}")
            continue
        try:
            status, body = fetch(url)
            if status != 200:
                log(f"SKIPPED (HTTP {status}): {feed['name']}")
                continue
            entries = parse_news_sitemap(body) if feed.get("type") == "news_sitemap" else parse_feed(body)
        except Exception as error:  # a broken feed must not stop the others
            log(f"SKIPPED ({type(error).__name__}: {error}): {feed['name']}")
            continue

        kept = 0
        funnel = {"feed": feed["name"], "items": len(entries), "undated": 0, "outside_dates": 0, "no_keyword": 0,
                  "cyber_or_fraud": 0, "already_known": 0, "other_districts": 0, "new": 0}
        for entry in entries:
            published = entry["published"]
            if not entry["link"] or not entry["title"] or published is None:
                funnel["undated"] += 1
                continue
            if not (start <= published.astimezone(timezone.utc).date() <= end):
                funnel["outside_dates"] += 1
                continue
            text = entry["title"] + " " + entry["summary"]
            hint = suggest(text)
            if hint.get("excluded"):
                funnel["cyber_or_fraud"] += 1
                continue
            if not hint["matched"]:
                funnel["no_keyword"] += 1
                continue
            if entry["link"] in seen_urls:
                funnel["already_known"] += 1
                continue
            area = find_area(text, gazetteer)
            district = (places.get(area, {}).get("district", "") if places and area else "") or (find_district(text, region) if region else "")
            if region and feed.get("scope", "local") == "state" and not (area or district):
                funnel["other_districts"] += 1
                continue  # statewide feed, and the story is not about our districts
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
                    "suggested_area": area,
                    "suggested_district": district,
                    "suggested_sensitive": "yes" if hint["sensitive"] else "",
                }
            )
            kept += 1
        funnel["new"] = kept
        if stats is not None:
            stats.append(funnel)
        log(f"{feed['name']}: {len(entries)} items, {kept} new candidate(s)")
        if delay and index < len(feeds) - 1:
            time.sleep(delay)
    return new_rows


def print_funnel(stats: List[Dict[str, Any]]) -> None:
    """Where did the stories go? Totals per feed (archived copies are added together)."""
    if not stats:
        return
    totals: Dict[str, Dict[str, Any]] = {}
    for row in stats:
        key = row["feed"].split(" [archive")[0]
        t = totals.setdefault(key, {k: 0 for k in row if k != "feed"})
        for k, v in row.items():
            if k != "feed":
                t[k] += v
    print(f"\n{'feed':34} {'items':>6} {'old/odd':>8} {'no crime word':>14} {'cyber':>6} {'known':>6} {'other dist.':>11} {'NEW':>5}")
    for name, t in totals.items():
        odd = t["undated"] + t["outside_dates"]
        print(f"{name[:34]:34} {t['items']:>6} {odd:>8} {t['no_keyword']:>14} {t['cyber_or_fraud']:>6} {t['already_known']:>6} {t['other_districts']:>11} {t['new']:>5}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--feeds", type=Path, default=Path("data/news/feeds.json"))
    ap.add_argument("--gazetteer", type=Path, default=default_gazetteer_path())
    ap.add_argument("--region", default="chennai-region", help="regions in data/news/regions.json; use \"none\" for no district focus")
    ap.add_argument("--output", type=Path, default=Path("data/news/candidates.csv"))
    ap.add_argument("--from", dest="start", default="2025-01-01", help="earliest publication date (YYYY-MM-DD)")
    ap.add_argument("--to", dest="end", default="2026-12-31", help="latest publication date (YYYY-MM-DD)")
    ap.add_argument("--delay", type=float, default=3.0, help="seconds to wait between feeds (be polite)")
    ap.add_argument("--backfill", action="store_true", help="also run the month-by-month Google News search feeds (off by default: read docs/NEWS_DATA_GUIDE.md first)")
    ap.add_argument("--wayback", action="store_true", help="also read Internet Archive copies of the enabled RSS feeds, to recover older headlines")
    ap.add_argument("--wayback-step", type=int, default=2, help="use one archived copy every N days")
    ap.add_argument("--max-snapshots", type=int, default=300, help="at most this many archived copies per feed per run")
    args = ap.parse_args()

    start = date.fromisoformat(args.start)
    end = date.fromisoformat(args.end)
    if args.wayback_step < 1:
        ap.error("--wayback-step must be at least 1")
    if args.max_snapshots < 1:
        ap.error("--max-snapshots must be at least 1")
    feeds = json.loads(args.feeds.read_text(encoding="utf-8"))["feeds"]
    if args.backfill:
        for feed in feeds:
            if feed.get("type") == "google_news":
                feed["enabled"] = True
    gazetteer = load_gazetteer(args.gazetteer)
    places = load_places(args.gazetteer)
    region = None if args.region == "none" else load_region(args.region)
    existing = read_rows(args.output)

    def fetch_robots(url: str) -> Tuple[int, str]:
        status, body = http_get(url, timeout=15)
        return status, body.decode("utf-8", "replace")

    gate = RobotsGate(fetch_robots)
    if args.wayback:
        archived: List[Dict[str, Any]] = []
        for feed in [f for f in feeds if f.get("type", "rss") == "rss" and f.get("enabled", True)]:
            try:
                snaps = wayback_snapshots(feed, start, end, lambda u: http_get(u, timeout=90), args.wayback_step, args.max_snapshots)
            except Exception as error:
                print(f"SKIPPED archive copies of {feed['name']} ({type(error).__name__}: {error})")
                continue
            print(f"{feed['name']}: {len(snaps)} archived copies to read (about {int(len(snaps) * args.delay / 60) + 1} min)")
            archived.extend(snaps)
        feeds = feeds + archived
    for feed in feeds:
        if feed.get("enabled", True) and feed.get("terms_note"):
            print(f"NOTE ({feed['name']}): {feed['terms_note']}")
    stats: List[Dict[str, Any]] = []
    new_rows = collect(feeds, start, end, existing, gazetteer, robots_ok=gate.allowed, delay=args.delay,
                       log=(lambda m: print(m) if ("SKIPPED" in m or "[archive" not in m) else None), region=region, places=places, stats=stats)
    print_funnel(stats)

    merged = existing + new_rows
    for row in merged:
        for column in COLUMNS:
            row.setdefault(column, "")
    write_rows(args.output, merged, COLUMNS)
    print(f"\n{len(new_rows)} new candidate(s) added; {len(merged)} in {args.output}")
    print("Next: read each article, fill the review columns (docs/NEWS_DATA_GUIDE.md), then run training.news_build.")


if __name__ == "__main__":
    main()
