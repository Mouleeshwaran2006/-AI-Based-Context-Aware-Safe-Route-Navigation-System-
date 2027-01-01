"""Offline tests for the news -> review sheet -> dataset pipeline.

The feed XML below is made up for the tests: it shows the SHAPE of real feeds, not real news.
"""

import json
import subprocess
import sys
from datetime import date
from pathlib import Path

import pytest

from training.fetch_facilities import CITY_BBOXES
from training.news_build import build, parse_hour
from training.news_collect import COLUMNS, collect, expand_feeds
from training.news_common import (
    RobotsGate,
    find_area,
    google_news_urls,
    load_gazetteer,
    near_duplicate,
    parse_feed,
    suggest,
    title_tokens,
)

ROOT = Path(__file__).resolve().parent.parent
GAZ = load_gazetteer(ROOT / "data" / "news" / "gazetteer_chennai.csv")

RSS = """<?xml version="1.0"?><rss version="2.0"><channel><title>t</title>
<item><title>Two men snatch chain from woman near Koyambedu</title><link>https://news.example/a1</link>
  <pubDate>Tue, 14 Jan 2025 08:30:00 +0530</pubDate><description>&lt;p&gt;Police said the woman was walking.&lt;/p&gt;</description></item>
<item><title>Woman's chain snatched near Koyambedu</title><link>https://other.example/b1</link>
  <pubDate>Tue, 14 Jan 2025 10:00:00 +0530</pubDate></item>
<item><title>Chain snatching in 2024 near Adyar</title><link>https://news.example/old</link>
  <pubDate>Mon, 30 Dec 2024 08:00:00 +0530</pubDate></item>
<item><title>Cricket: Chennai win by five wickets</title><link>https://news.example/cricket</link>
  <pubDate>Wed, 15 Jan 2025 08:00:00 +0530</pubDate></item>
<item><title>Cyber theft: man loses Rs 2 lakh online</title><link>https://news.example/cyber</link>
  <pubDate>Wed, 15 Jan 2025 09:00:00 +0530</pubDate></item>
<item><title>கோயம்பேடு அருகே பெண்ணிடம் செயின் பறிப்பு</title><link>https://news.example/ta1</link>
  <pubDate>Thu, 16 Jan 2025 07:00:00 +0530</pubDate></item>
<item><title>College student molested in bus, accused held</title><link>https://news.example/m1</link>
  <pubDate>Fri, 17 Jan 2025 07:00:00 +0530</pubDate></item>
<item><title>No date on this robbery story</title><link>https://news.example/nodate</link></item>
</channel></rss>"""

ATOM = """<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015">
<entry><title>Woman stalked and attacked near Velachery</title><link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
<published>2025-03-02T10:00:00+00:00</published></entry></feed>"""

GNEWS = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Woman robbed at knifepoint in Tambaram - The Hindu</title><link>https://news.google.com/rss/articles/xyz</link>
<pubDate>Sun, 02 Feb 2025 05:00:00 GMT</pubDate><source url="https://www.thehindu.com">The Hindu</source></item></channel></rss>"""

START, END = date(2025, 1, 1), date(2026, 12, 31)


def feeds_for(*pairs):
    return [{"name": n, "outlet": o, "type": "rss", "url": u} for n, o, u in pairs]


def fetcher(mapping):
    def fetch(url):
        value = mapping[url]
        if isinstance(value, Exception):
            raise value
        if isinstance(value, int):
            return value, b""
        return 200, value.encode("utf-8")

    return fetch


# ------------------------------------------------------------------ parsing / suggestions
def test_parse_rss_atom_and_google_news():
    rss = parse_feed(RSS.encode())
    assert len(rss) == 8 and rss[0]["published"].year == 2025 and "walking" in rss[0]["summary"] and "<p>" not in rss[0]["summary"]
    assert rss[-1]["published"] is None
    atom = parse_feed(ATOM.encode())
    assert atom[0]["link"].endswith("watch?v=abc") and atom[0]["published"].month == 3
    g = parse_feed(GNEWS.encode())
    assert g[0]["outlet_hint"] == "The Hindu"
    with pytest.raises(Exception):
        parse_feed(b"<not xml")


def test_suggestions_english_tamil_and_sensitivity():
    assert suggest("Two men snatch chain from woman")["category"] == "chain_snatching"
    assert suggest("கோயம்பேடு அருகே செயின் பறிப்பு")["category"] == "chain_snatching"
    assert suggest("Student molested in bus")["sensitive"] is True
    assert suggest("Woman raped in lodge")["severity"] == 5
    assert suggest("Cricket: Chennai win")["matched"] == []
    assert suggest("Cyber theft of Rs 2 lakh")["matched"] == [], "cyber crime is not street safety"


def test_gazetteer_prefers_longest_match_and_reads_tamil():
    assert find_area("woman molested near West Mambalam station", GAZ) == "West Mambalam"
    assert find_area("kidnap attempt in Mambalam", GAZ) == "Mambalam"
    assert find_area("கோயம்பேடு அருகே", GAZ) == "Koyambedu"
    assert find_area("incident in Madurai", GAZ) == ""
    assert find_area("Tambaramanchery road", GAZ) == "", "must not match inside a longer word"


def test_near_duplicate_titles():
    a, b = title_tokens("Two men snatch chain from woman near Koyambedu"), title_tokens("Woman's chain snatched near Koyambedu")
    assert near_duplicate(a, b), "same story, different wording"
    assert not near_duplicate(title_tokens("Chain snatched near Adyar"), title_tokens("Molested in bus near Velachery"))
    assert not near_duplicate(title_tokens("Chain snatched near Adyar"), title_tokens("Chain snatched near Velachery")), "different place"
    assert not near_duplicate(frozenset(), a)


def test_google_news_month_windows():
    urls = google_news_urls("Chennai chain snatching", START, END)
    assert len(urls) == 24
    assert "after%3A2025-01-01" in urls[0] and "before%3A2025-02-01" in urls[0]
    assert "after%3A2025-12-01" in urls[11] and "before%3A2026-01-01" in urls[11]  # year rolls over
    assert all("hl=en-IN" in u for u in urls)


def test_expand_feeds_skips_disabled_and_expands_backfill():
    feeds = [
        {"name": "a", "type": "rss", "url": "u1", "enabled": True},
        {"name": "b", "type": "rss", "url": "u2", "enabled": False},
        {"name": "g", "type": "google_news", "query": "q", "enabled": True},
        {"name": "g2", "type": "google_news", "query": "q", "enabled": False},
    ]
    out = expand_feeds(feeds, date(2025, 1, 1), date(2025, 3, 31))
    assert [f["name"] for f in out][0] == "a" and len(out) == 1 + 3
    assert out[1]["name"].endswith("(2025-01)")


# ------------------------------------------------------------------ collect
def test_collect_filters_window_keywords_duplicates_and_adds_hints():
    logs = []
    rows = collect(
        feeds_for(("Hindu", "The Hindu", "http://f/1"), ("TOI", "Times of India", "http://f/2")),
        START, END, [], GAZ,
        fetch=fetcher({"http://f/1": RSS, "http://f/2": RSS}), log=logs.append,
    )
    titles = [r["title"] for r in rows]
    assert "Two men snatch chain from woman near Koyambedu" in titles
    assert not any("2024" in t or "Cricket" in t or "Cyber" in t or "No date" in t for t in titles)
    twin = next(r for r in rows if r["url"] == "https://other.example/b1")
    original = next(r for r in rows if r["url"].endswith("/a1"))
    assert twin["possible_duplicate_of"] == original["id"], "kept, but flagged for the reviewer"
    assert original["possible_duplicate_of"] == ""
    assert next(r for r in rows if r["url"].endswith("/m1"))["possible_duplicate_of"] == ""
    assert len([r for r in rows if r["url"] == "https://news.example/a1"]) == 1, "same link from two feeds counted once"
    first = next(r for r in rows if r["url"].endswith("/a1"))
    assert (first["suggested_category"], first["suggested_area"], first["published"]) == ("chain_snatching", "Koyambedu", "2025-01-14")
    tamil = next(r for r in rows if r["url"].endswith("/ta1"))
    assert tamil["suggested_area"] == "Koyambedu"
    mol = next(r for r in rows if r["url"].endswith("/m1"))
    assert mol["suggested_sensitive"] == "yes"
    assert all("description" not in r and "summary" not in r for r in rows), "article text is not stored"


def test_collect_never_readds_existing_rows_and_uses_outlet_hints():
    existing = [{"url": "https://news.example/a1", "title": "Two men snatch chain from woman near Koyambedu", "include": "yes", "category": "chain_snatching"}]
    rows = collect(feeds_for(("Hindu", "The Hindu", "http://f/1")), START, END, existing, GAZ, fetch=fetcher({"http://f/1": RSS}))
    assert all(r["url"] != "https://news.example/a1" for r in rows)

    g = collect([{"name": "GN", "type": "rss", "url": "http://g/1"}], START, END, [], GAZ, fetch=fetcher({"http://g/1": GNEWS}))
    assert g[0]["outlet"] == "The Hindu" and g[0]["suggested_area"] == "Tambaram"
    atom = collect([{"name": "YT", "outlet": "Some TV channel", "type": "rss", "url": "http://y/1"}], START, END, [], GAZ, fetch=fetcher({"http://y/1": ATOM}))
    assert atom[0]["suggested_area"] == "Velachery"


def test_one_broken_feed_does_not_stop_the_others_and_robots_is_obeyed():
    logs = []
    rows = collect(
        feeds_for(("down", "X", "http://f/down"), ("bad", "X", "http://f/bad"), ("error", "X", "http://f/err"), ("blocked", "X", "http://f/blocked"), ("ok", "The Hindu", "http://f/ok")),
        START, END, [], GAZ,
        fetch=fetcher({"http://f/down": ConnectionError("no route"), "http://f/bad": "<<<not xml", "http://f/err": 503, "http://f/blocked": RSS, "http://f/ok": RSS}),
        robots_ok=lambda url: "blocked" not in url, log=logs.append,
    )
    assert rows, "the working feed still produced candidates"
    text = "\n".join(logs)
    assert "SKIPPED" in text and "robots.txt" in text and "HTTP 503" in text


def test_robots_gate_rules():
    def gate(status, body=""):
        return RobotsGate(lambda url: (status, body))

    assert gate(200, "User-agent: *\nDisallow: /private").allowed("https://s.example/public/feed")
    assert not gate(200, "User-agent: *\nDisallow: /private").allowed("https://s.example/private/feed")
    assert gate(404).allowed("https://s.example/feed"), "no robots.txt means allowed"
    assert not gate(500).allowed("https://s.example/feed"), "cannot read robots.txt: do not fetch"

    def broken(url):
        raise OSError("down")

    assert not RobotsGate(broken).allowed("https://s.example/feed")


# ------------------------------------------------------------------ build
BBOX = CITY_BBOXES["chennai"]
PLACES = {
    "koyambedu, chennai": (13.0694, 80.1948),
    "koyambedu bus stand, koyambedu, chennai": (13.0690, 80.1960),   # ~150 m from the area point
    "adyar, chennai": (13.0063, 80.2574),
    "velachery, chennai": (12.9815, 80.2180),
    "tambaram, chennai": (12.9249, 80.1000),
    "far away road, adyar, chennai": (13.1500, 80.3000),             # >4 km from Adyar: rejected as a road match
}


def geocode(query):
    return PLACES.get(query.strip().lower())


def review(**kw):
    base = {"id": "x", "url": "https://news.example/x", "outlet": "The Hindu", "published": "2025-03-12", "include": "yes",
            "category": "chain_snatching", "severity": "3", "incident_date": "2025-03-10", "time_of_day": "", "area": "Koyambedu",
            "road_or_landmark": "", "lat": "", "lon": "", "sensitive": "", "suggested_sensitive": "", "notes": ""}
    base.update(kw)
    return base


def run_build(rows):
    return build(rows, START, END, "chennai", BBOX, geocode)


def test_build_precision_levels_and_merging_of_duplicate_reports():
    rows = [
        review(id="a", url="https://a", road_or_landmark="Koyambedu bus stand", time_of_day="9 pm"),
        review(id="b", url="https://b", outlet="Times of India", incident_date="2025-03-11"),
    ]
    records, rejected, card = run_build(rows)
    assert not rejected and len(records) == 1
    r = records[0]
    assert r["report_count"] == 2 and r["outlets"] == "The Hindu|Times of India" and r["trust"] == 0.8
    assert r["precision_m"] == 400 and r["road_name"] == "Koyambedu bus stand", "most precise of the merged reports wins"
    assert r["hour"] == 21 and r["timestamp"] == "2025-03-10 21:00:00"
    assert "Media-reported (2 reports)" in r["safety_notes"]
    assert card["counts"]["mergedAway"] == 1 and card["basis"] == "media_reports" and card["verified"] is False
    assert card["byLocationPrecision"] == {400: 1}


def test_build_explicit_coordinates_and_area_fallback():
    records, rejected, _ = run_build([
        review(id="p", url="https://p", category="theft", severity="2", lat="13.05", lon="80.24", area="Adyar", incident_date="2025-04-01"),
        review(id="r", url="https://r", category="assault", severity="4", area="Adyar", road_or_landmark="Far Away Road", incident_date="2025-05-01"),
    ])
    by_cat = {r["category"]: r for r in records}
    assert by_cat["theft"]["precision_m"] == 150 and by_cat["theft"]["latitude"] == 13.05
    assert by_cat["assault"]["precision_m"] == 1200, "a road result 4 km+ from the area is not trusted: falls back to the area"


def test_sensitive_reports_are_never_pinned_to_a_place():
    records, rejected, card = run_build([
        review(id="s", url="https://s", category="harassment", suggested_sensitive="yes", sensitive="",
               road_or_landmark="Koyambedu bus stand", lat="13.0705", lon="80.1971", incident_date="2025-06-01"),
        review(id="s2", url="https://s2", category="assault", sensitive="yes", area="", incident_date="2025-06-02"),
    ])
    assert len(records) == 1 and records[0]["precision_m"] == 1200
    assert records[0]["road_name"] == ""
    assert (records[0]["latitude"], records[0]["longitude"]) == (round(13.0694, 5), round(80.1948, 5)), "the typed coordinates were ignored"
    assert "area name is required" in rejected[0]["reason"]


def test_build_rejects_with_clear_reasons_and_ignores_unreviewed_rows():
    rows = [
        review(id="1", url="https://1", incident_date="2024-12-31"),
        review(id="2", url="https://2", category="cat"),
        review(id="3", url="https://3", area="Nowhere"),
        review(id="4", url="https://4", lat="51.5", lon="-0.12", area=""),
        review(id="5", url="https://5", incident_date="14 March"),
        review(id="6", url="https://6", severity="high"),
        review(id="7", url="https://7", include=""),
        review(id="8", url="https://8", include="no"),
        review(id="9", url="https://9", incident_date="", published="2025-07-07", area="Velachery"),
    ]
    records, rejected, card = run_build(rows)
    reasons = {r["id"]: r["reason"] for r in rejected}
    assert "outside" in reasons["1"] and "category must be" in reasons["2"] and "could not find the place" in reasons["3"]
    assert "outside the project area" in reasons["4"] and "incident_date" in reasons["5"] and "severity" in reasons["6"]
    assert set(reasons) == {"1", "2", "3", "4", "5", "6"}, "rows 7 and 8 were not included, so they are not even counted"
    assert len(records) == 1 and records[0]["timestamp"] == "2025-07-07"
    assert card["counts"]["reviewedYes"] == 7 and card["counts"]["datesTakenFromPublication"] == 1


def test_parse_hour_formats():
    assert [parse_hour(x) for x in ("9 pm", "9pm", "12 am", "13:45", "21", "night", "late_night", "banana", "", "25")] == [21, 21, 0, 13, 21, 22, 1, None, None, None]


# ------------------------------------------------------------------ the dataset really changes the AI behaviour
def test_built_dataset_loads_with_card_and_warns_about_approximate_locations(tmp_path, monkeypatch):
    from app import config
    import app.main as main
    from training.news_build import OUT_COLUMNS
    from training.news_common import write_rows

    records, _, card = run_build([review(id="a", url="https://a", severity="5", category="harassment", sensitive="yes", incident_date="2025-03-10", time_of_day="night")])
    out = tmp_path / "incidents.csv"
    write_rows(out, records, OUT_COLUMNS)
    Path(str(out) + ".meta.json").write_text(json.dumps(card), encoding="utf-8")

    monkeypatch.setattr(config, "INCIDENTS_PATH", out)
    monkeypatch.setattr(config, "INTERNAL_API_KEY", "")
    monkeypatch.setattr(config, "FACILITIES_PATH", tmp_path / "none.json")
    monkeypatch.setattr(config, "HOTSPOTS_PATH", tmp_path / "none.json")
    monkeypatch.setattr(config, "MODEL_PATH", tmp_path / "none.joblib")
    main.build_state()
    assert main.state.provenance["basis"] == "media_reports" and main.state.provenance["verified"] is False
    assert main.state.records[0]["precision_m"] == 1200 and main.state.records[0]["trust"] == 0.6

    from fastapi.testclient import TestClient
    with TestClient(main.app) as client:
        coords = [{"latitude": 13.0694 + i * 0.0006, "longitude": 80.1948} for i in range(15)]
        res = client.post("/assess-route", json={"hour": 22, "routes": [{"id": "r", "name": "R", "durationSeconds": 300, "coordinates": coords}]}).json()
        assert res["dataProvenance"]["basis"] == "media_reports"
        assert any("approximate" in w for w in res["routes"][0]["warnings"])


def test_build_cli_refuses_to_overwrite_someone_elses_dataset(tmp_path):
    existing = tmp_path / "incidents.csv"
    existing.write_text("latitude,longitude,category\n13,80,theft\n", encoding="utf-8")
    cand = tmp_path / "c.csv"
    cand.write_text("id,url,include\n1,https://x,yes\n", encoding="utf-8")
    r = subprocess.run([sys.executable, "-m", "training.news_build", "--input", str(cand), "--output", str(existing)], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode != 0 and "--force" in (r.stderr + r.stdout)
    assert existing.read_text(encoding="utf-8").startswith("latitude,longitude"), "the file was left untouched"


# ------------------------------------------------------------------ inter-reviewer agreement
def test_cohens_kappa_known_values():
    from training.news_agreement import cohens_kappa

    assert cohens_kappa([("yes", "yes"), ("no", "no"), ("yes", "yes"), ("no", "no")]) == 1.0
    assert cohens_kappa([("yes", "no"), ("no", "yes")] * 2) == -1.0
    # textbook example: 20 yes/yes, 5 yes/no, 10 no/yes, 15 no/no -> kappa = 0.4
    pairs = [("yes", "yes")] * 20 + [("yes", "no")] * 5 + [("no", "yes")] * 10 + [("no", "no")] * 15
    assert round(cohens_kappa(pairs), 2) == 0.4
    assert cohens_kappa([("a", "a")] * 5) == 1.0


def test_agreement_report_ignores_unreviewed_and_compares_categories_only_where_both_include():
    from training.news_agreement import compare

    a = [{"id": "1", "include": "yes", "category": "theft", "title": "t1"}, {"id": "2", "include": "no", "category": "", "title": "t2"},
         {"id": "3", "include": "yes", "category": "assault", "title": "t3"}, {"id": "4", "include": "", "category": "", "title": "t4"}]
    b = [{"id": "1", "include": "yes", "category": "theft"}, {"id": "2", "include": "yes", "category": "theft"},
         {"id": "3", "include": "yes", "category": "harassment"}, {"id": "4", "include": "yes", "category": "theft"}]
    report = compare(a, b)
    assert report["include"]["compared"] == 3                  # row 4 was not reviewed by A
    assert report["include"]["percentAgreement"] == 66.7       # disagree on row 2
    assert report["category"]["compared"] == 2                 # rows 1 and 3 only
    assert report["category"]["percentAgreement"] == 50.0
    assert {d["id"] for d in report["disagreements"]} == {"2", "3"}


def test_an_unreachable_lookup_service_stops_the_build_and_writes_nothing(tmp_path, monkeypatch):
    import training.news_build as nb

    def unreachable(query):
        raise nb.GeocodeUnavailable("offline")

    monkeypatch.setattr(nb, "make_nominatim_geocoder", lambda *a, **k: unreachable)
    cand = tmp_path / "c.csv"
    cand.write_text("id,url,include,category,severity,incident_date,area\n1,https://x,yes,theft,2,2025-03-10,Adyar\n", encoding="utf-8")
    out = tmp_path / "incidents.csv"
    monkeypatch.setattr(sys, "argv", ["news_build", "--input", str(cand), "--output", str(out), "--rejected", str(tmp_path / "rej.csv"), "--geocode-cache", str(tmp_path / "gc.json"), "--gazetteer", str(ROOT / "data" / "news" / "gazetteer_chennai.csv")])
    with pytest.raises(SystemExit) as stop:
        nb.main()
    assert "Nothing was written" in str(stop.value)
    assert not out.exists() and not Path(str(out) + ".meta.json").exists() and not (tmp_path / "rej.csv").exists()

    with pytest.raises(nb.GeocodeUnavailable):
        build([review()], START, END, "chennai", BBOX, unreachable)
