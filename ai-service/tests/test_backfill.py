"""Funnel diagnostics and Internet Archive backfill (offline: the archive's answers are faked)."""

import json
from datetime import date

import pytest

from tests.test_news import GAZ, RSS
from training.news_collect import collect, print_funnel, wayback_snapshots

START, END = date(2025, 1, 1), date(2026, 12, 31)
FEED = {"name": "The Hindu - Chennai", "outlet": "The Hindu", "type": "rss", "url": "https://www.thehindu.com/news/cities/chennai/feeder/default.rss"}


def cdx(*stamps):
    return (200, json.dumps([["timestamp", "statuscode"]] + [[s, "200"] for s in stamps]).encode())


def test_funnel_accounts_for_every_item():
    stats = []
    rows = collect([FEED], START, END, [], GAZ, fetch=lambda u: (200, RSS.encode()), stats=stats)
    f = stats[0]
    assert f["items"] == 8 and f["new"] == len(rows) == 4
    assert (f["undated"], f["outside_dates"], f["no_keyword"], f["cyber_or_fraud"], f["already_known"]) == (1, 1, 1, 1, 0)
    assert sum(v for k, v in f.items() if k not in ("feed", "items")) == f["items"], "nothing disappears unexplained"


def test_funnel_separates_already_known_and_other_districts():
    from training.news_common import load_places, load_region
    from pathlib import Path

    root = Path(__file__).resolve().parent.parent
    region = load_region(path=root / "data" / "news" / "regions.json")
    places = load_places(root / "data" / "news" / "gazetteer_chennai.csv")
    xml = """<rss version="2.0"><channel>
    <item><title>Chain snatching in Madurai</title><link>https://s/1</link><pubDate>Mon, 03 Feb 2025 08:00:00 +0530</pubDate></item>
    <item><title>Chain snatched near Tambaram</title><link>https://s/2</link><pubDate>Mon, 03 Feb 2025 08:00:00 +0530</pubDate></item></channel></rss>"""
    state_feed = {**FEED, "scope": "state"}
    stats = []
    collect([state_feed], START, END, [{"url": "https://s/2", "title": "x", "published": "2025-02-03"}], GAZ,
            fetch=lambda u: (200, xml.encode()), region=region, places=places, stats=stats)
    assert (stats[0]["other_districts"], stats[0]["already_known"], stats[0]["new"]) == (1, 1, 0)


def test_archive_copies_are_one_per_step_and_inside_the_window():
    stamps = ["20241230101500", "20250101000000", "20250102120000", "20250103000000", "20250104000000", "20250105000000", "20261231235959", "20270101000000"]
    snaps = wayback_snapshots(FEED, START, END, lambda url: cdx(*stamps), step_days=2)
    days = [s["name"].split("archive ")[1].rstrip("]") for s in snaps]
    assert days == ["2025-01-01", "2025-01-03", "2025-01-05", "2026-12-31"], "2024 and 2027 excluded; at least 2 days apart"
    first = snaps[0]
    assert first["url"] == f"https://web.archive.org/web/20250101000000id_/{FEED['url']}", "id_ returns the original, unmodified feed"
    assert first["origin_url"] == FEED["url"] and first["type"] == "rss" and first["outlet"] == "The Hindu"


def test_archive_limits_and_failures():
    many = [f"2025{m:02d}{d:02d}120000" for m in range(1, 7) for d in range(1, 28)]
    assert len(wayback_snapshots(FEED, START, END, lambda u: cdx(*many), step_days=1, max_snapshots=10)) == 10
    assert wayback_snapshots(FEED, START, END, lambda u: cdx(), step_days=2) == []
    with pytest.raises(RuntimeError, match="HTTP 503"):
        wayback_snapshots(FEED, START, END, lambda u: (503, b""))
    with pytest.raises(ValueError, match="step_days must be at least 1"):
        wayback_snapshots(FEED, START, END, lambda u: cdx(), step_days=0)
    with pytest.raises(ValueError, match="max_snapshots must be at least 1"):
        wayback_snapshots(FEED, START, END, lambda u: cdx(), max_snapshots=0)


def test_index_request_asks_for_the_feed_between_the_years_with_one_copy_per_day():
    seen = []
    wayback_snapshots(FEED, START, END, lambda url: (seen.append(url), cdx())[1])
    q = seen[0]
    assert q.startswith("https://web.archive.org/cdx/search/cdx?") and "thehindu.com" in q
    assert "from=2025" in q and "to=2026" in q and "collapse=timestamp%3A8" in q and "statuscode%3A200" in q


def test_robots_is_checked_against_the_publisher_not_the_archive_and_old_stories_are_recovered():
    asked = []
    snap = {**FEED, "name": "The Hindu - Chennai [archive 2025-01-14]", "origin_url": FEED["url"],
            "url": "https://web.archive.org/web/20250114000000id_/" + FEED["url"]}
    rows = collect([snap], START, END, [], GAZ, fetch=lambda u: (200, RSS.encode()), robots_ok=lambda u: (asked.append(u), True)[1])
    assert asked == [FEED["url"]]
    assert any(r["url"] == "https://news.example/a1" for r in rows)
    # if the publisher forbids it, the archived copy is skipped too
    skipped = collect([snap], START, END, [], GAZ, fetch=lambda u: (200, RSS.encode()), robots_ok=lambda u: False)
    assert skipped == []


def test_funnel_table_adds_archive_copies_together(capsys):
    rows = [{"feed": "The Hindu - Chennai [archive 2025-01-01]", "items": 60, "undated": 0, "outside_dates": 5, "no_keyword": 50, "cyber_or_fraud": 1, "already_known": 2, "other_districts": 0, "new": 2},
            {"feed": "The Hindu - Chennai [archive 2025-01-03]", "items": 60, "undated": 0, "outside_dates": 5, "no_keyword": 48, "cyber_or_fraud": 0, "already_known": 5, "other_districts": 0, "new": 2}]
    print_funnel(rows)
    out = capsys.readouterr().out
    assert out.count("The Hindu - Chennai") == 1 and "120" in out
