"""Tests for the three-district focus: region config, district-aware collection and building,
OpenStreetMap place list, coverage report, sitemaps and the community form importer."""

import csv
import json
from datetime import date
from pathlib import Path

import pytest

from training.build_gazetteer import build_query, merge_districts, parse_places
from training.community_import import convert, parse_date
from training.news_collect import collect, expand_feeds
from training.news_coverage import coverage, summarise
from training.news_build import build
from training.news_common import (
    PLACE_PRECISION_M,
    find_district,
    load_gazetteer,
    load_places,
    load_region,
    parse_news_sitemap,
)

ROOT = Path(__file__).resolve().parent.parent
REGION = load_region(path=ROOT / "data" / "news" / "regions.json")
STARTER = ROOT / "data" / "news" / "gazetteer_chennai.csv"
START, END = date(2025, 1, 1), date(2026, 12, 31)


# ------------------------------------------------------------------ region + starter list
def test_region_defines_exactly_the_three_districts():
    assert set(REGION["districts"]) == {"Chennai", "Chengalpattu", "Kancheepuram"}
    s, w, n, e = REGION["bbox"]
    assert s < n and w < e
    assert find_district("Woman robbed near Chengalpet bus stand", REGION) == "Chengalpattu"
    assert find_district("காஞ்சிபுரம் பேருந்து நிலையம்", REGION) == "Kancheepuram"
    assert find_district("robbery in Madurai", REGION) == ""
    assert find_district("Tiruvallur police arrest gang", REGION) == ""


def test_starter_gazetteer_covers_the_districts_and_excludes_tiruvallur():
    places = load_places(STARTER)
    districts = {info["district"] for info in places.values()}
    assert {"Chennai", "Chengalpattu", "Kancheepuram"} <= districts
    assert districts <= {"Chennai", "Chengalpattu", "Kancheepuram", ""}
    assert not {"Avadi", "Poonamallee"} & set(places), "Tiruvallur district is outside the project"
    assert places["Tambaram"]["district"] == "Chengalpattu" and places["Koyambedu"]["district"] == "Chennai"
    assert places["Kanchipuram"]["tamil"] == "காஞ்சிபுரம்"


# ------------------------------------------------------------------ OpenStreetMap place list
OVERPASS = {"elements": [
    {"type": "node", "id": 1, "lat": 12.9249, "lon": 80.1, "tags": {"name": "Tambaram", "name:ta": "தாம்பரம்", "place": "town"}},
    {"type": "way", "id": 2, "center": {"lat": 12.9101, "lon": 80.0903}, "tags": {"name": "Selaiyur", "place": "suburb"}},
    {"type": "node", "id": 3, "lat": 12.95, "lon": 80.12, "tags": {"name": "காமராஜபுரம்", "place": "suburb"}},          # Tamil-only name
    {"type": "node", "id": 4, "lat": 12.96, "lon": 80.13, "tags": {"name": "காமராஜபுரம்", "name:en": "Kamarajapuram", "place": "suburb"}},
    {"type": "node", "id": 5, "lat": 12.9249, "lon": 80.1, "tags": {"name": "Tambaram", "place": "town"}},              # duplicate
    {"type": "node", "id": 6, "tags": {"name": "No coordinates", "place": "village"}},
    {"type": "node", "id": 7, "lat": 12.0, "lon": 80.0, "tags": {"place": "hamlet"}},                                    # no name
]}


def test_overpass_places_parsing_and_naming():
    places = parse_places(OVERPASS, "Chengalpattu")
    assert [p["name"] for p in places] == ["Tambaram", "Selaiyur", "Kamarajapuram"]
    t = places[0]
    assert (t["tamil"], t["kind"], t["district"], t["lat"]) == ("தாம்பரம்", "town", "Chengalpattu", 12.9249)
    assert places[1]["lat"] == 12.9101, "ways use their centre"
    assert places[2]["tamil"] == "காமராஜபுரம்", "Tamil-script name kept in the Tamil column"


def test_same_name_in_two_districts_stays_addressable():
    rows = merge_districts({"Chennai": [{"name": "Periyar Nagar", "district": "Chennai"}],
                            "Kancheepuram": [{"name": "Periyar Nagar", "district": "Kancheepuram"}, {"name": "Walajabad", "district": "Kancheepuram"}]})
    assert sorted(r["name"] for r in rows) == ["Periyar Nagar", "Periyar Nagar (Kancheepuram)", "Walajabad"]


def test_overpass_query_targets_district_boundaries():
    q = build_query(REGION["districts"]["Chengalpattu"]["osm_names"])
    assert '"admin_level"="5"' in q and "Chengalpattu" in q and "area.d" in q and "out tags center" in q


# ------------------------------------------------------------------ district-aware collection
FEED = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Woman's chain snatched near Tambaram</title><link>https://s.example/1</link><pubDate>Mon, 03 Feb 2025 08:00:00 +0530</pubDate></item>
<item><title>Chain snatching reported in Madurai</title><link>https://s.example/2</link><pubDate>Mon, 03 Feb 2025 09:00:00 +0530</pubDate></item>
<item><title>Woman robbed in Chengalpattu district</title><link>https://s.example/3</link><pubDate>Mon, 03 Feb 2025 10:00:00 +0530</pubDate></item>
<item><title>Woman molested in bus in Salem</title><link>https://s.example/4</link><pubDate>Mon, 03 Feb 2025 11:00:00 +0530</pubDate></item>
</channel></rss>"""
PLACES = load_places(STARTER)
GAZ = load_gazetteer(STARTER)


def run_collect(scope):
    return collect([{"name": "f", "outlet": "X", "type": "rss", "url": "http://f", "scope": scope}], START, END, [], GAZ,
                   fetch=lambda url: (200, FEED.encode()), region=REGION, places=PLACES)


def test_statewide_feeds_keep_only_stories_about_the_three_districts():
    rows = run_collect("state")
    assert {r["url"] for r in rows} == {"https://s.example/1", "https://s.example/3"}
    by_url = {r["url"]: r for r in rows}
    assert by_url["https://s.example/1"]["suggested_area"] == "Tambaram" and by_url["https://s.example/1"]["suggested_district"] == "Chengalpattu"
    assert by_url["https://s.example/3"]["suggested_district"] == "Chengalpattu"


def test_city_edition_feeds_keep_everything_relevant():
    assert len(run_collect("local")) == 4


SITEMAP = """<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
<url><loc>https://site.example/a</loc><news:news><news:publication><news:name>Some Daily</news:name><news:language>en</news:language></news:publication>
<news:publication_date>2025-02-03T08:00:00+05:30</news:publication_date><news:title>Chain snatched near Velachery</news:title></news:news></url>
<url><loc>https://site.example/no-news-block</loc></url></urlset>"""


def test_news_sitemaps_are_supported_for_sites_without_rss():
    entries = parse_news_sitemap(SITEMAP.encode())
    assert len(entries) == 1 and entries[0]["outlet_hint"] == "Some Daily" and entries[0]["published"].year == 2025
    rows = collect([{"name": "sm", "type": "news_sitemap", "url": "http://sm"}], START, END, [], GAZ,
                   fetch=lambda url: (200, SITEMAP.encode()), region=REGION, places=PLACES)
    assert rows[0]["outlet"] == "Some Daily" and rows[0]["suggested_area"] == "Velachery" and rows[0]["suggested_district"] == "Chennai"


def test_default_feed_config_is_sensible():
    feeds = json.loads((ROOT / "data" / "news" / "feeds.json").read_text(encoding="utf-8"))["feeds"]
    by_name = {f["name"]: f for f in feeds}
    assert by_name["The Hindu - Tamil Nadu"]["scope"] == "state" and by_name["The Hindu - Chennai"]["scope"] == "local"
    assert by_name["Times of India - Chennai"]["enabled"] is False, "personal-use-only terms: opt in deliberately"
    backfill = [f for f in feeds if f["type"] == "google_news"]
    assert len(backfill) == 9 and not any(f["enabled"] for f in backfill)
    joined = " ".join(f["query"] for f in backfill)
    assert all(word in joined for word in ("Chengalpattu", "Kancheepuram", "Tambaram", "Sriperumbudur"))
    assert len(expand_feeds(backfill[:1] and [{**backfill[0], "enabled": True}], START, END)) == 24


# ------------------------------------------------------------------ district-aware build
BBOX = tuple(REGION["bbox"])
TEST_PLACES = {
    "Tambaram": {"district": "Chengalpattu", "lat": 12.9249, "lon": 80.1000, "tamil": "", "kind": "town"},
    "Kovalam": {"district": "Chengalpattu", "lat": 12.7900, "lon": 80.2500, "tamil": "", "kind": "village"},
    "Velachery": {"district": "Chennai", "lat": 12.9815, "lon": 80.2180, "tamil": "", "kind": "suburb"},
    "Avadi": {"district": "Tiruvallur", "lat": 13.1147, "lon": 80.0980, "tamil": "", "kind": "town"},
    "Nocoords": {"district": "Chennai", "lat": None, "lon": None, "tamil": "", "kind": "suburb"},
}


def review(**kw):
    base = {"id": "x", "url": "https://x", "outlet": "The Hindu", "published": "2025-03-12", "include": "yes", "category": "theft",
            "severity": "2", "incident_date": "2025-03-10", "area": "Velachery", "road_or_landmark": "", "lat": "", "lon": "",
            "sensitive": "", "suggested_sensitive": "", "time_of_day": ""}
    base.update(kw)
    return base


def run_build(rows, **kw):
    return build(rows, START, END, "Tamil Nadu", BBOX, lambda q: None, places=TEST_PLACES, allowed_districts=list(REGION["districts"]), **kw)


def test_places_come_from_the_gazetteer_with_precision_by_kind_and_a_district():
    records, rejected, card = run_build([
        review(id="1", url="https://1", area="Tambaram", category="assault", severity="4"),
        review(id="2", url="https://2", area="Kovalam", category="theft"),
        review(id="3", url="https://3", area="Velachery", category="harassment"),
    ])
    assert not rejected
    by_area = {r["area"]: r for r in records}
    assert by_area["Tambaram"]["precision_m"] == PLACE_PRECISION_M["town"] == 2500
    assert by_area["Kovalam"]["precision_m"] == PLACE_PRECISION_M["village"] == 800
    assert (by_area["Tambaram"]["latitude"], by_area["Tambaram"]["longitude"]) == (12.9249, 80.1)
    assert by_area["Tambaram"]["district"] == "Chengalpattu" and by_area["Velachery"]["district"] == "Chennai"
    assert card["byDistrict"] == {"Chengalpattu": 2, "Chennai": 1}


def test_places_outside_the_districts_or_not_in_the_gazetteer_are_refused_with_reasons():
    records, rejected, _ = run_build([
        review(id="a", url="https://a", area="Avadi"),
        review(id="b", url="https://b", area="Atlantis"),
        review(id="c", url="https://c", area="Nocoords"),
    ])
    reasons = {r["id"]: r["reason"] for r in rejected}
    assert "Tiruvallur district" in reasons["a"] and "not in the gazetteer" in reasons["b"]
    assert len(records) == 0 and "c" in reasons, "a place with no coordinates and no geocoder hit cannot be placed"
    # --allow-unlisted lets a reviewer use a name the list lacks (looked up on OpenStreetMap, district unverified)
    ok, rej, _ = build([review(id="b", url="https://b", area="Atlantis")], START, END, "Tamil Nadu", BBOX, lambda q: (12.95, 80.2),
                       places=TEST_PLACES, allowed_districts=list(REGION["districts"]), allow_unlisted=True)
    assert len(ok) == 1 and ok[0]["district"] == ""


def test_sensitive_reports_never_get_tighter_than_area_level_even_for_a_village():
    records, _, _ = run_build([review(id="s", url="https://s", area="Kovalam", category="harassment", sensitive="yes", lat="12.79", lon="80.25")])
    assert records[0]["precision_m"] == 1200 and records[0]["road_name"] == ""


def test_typed_coordinates_get_the_nearest_known_district():
    records, _, _ = run_build([review(id="p", url="https://p", area="", lat="12.9249", lon="80.0990")])
    assert records[0]["district"] == "Chengalpattu" and records[0]["precision_m"] == 150


# ------------------------------------------------------------------ coverage report
def test_coverage_counts_labelled_and_nearby_incidents_and_never_calls_gaps_safe():
    incidents = [{"id": "i1", "area": "Tambaram", "latitude": "12.9249", "longitude": "80.1000"},
                 {"id": "i2", "area": "", "latitude": "12.7905", "longitude": "80.2502"},   # near Kovalam, unlabelled
                 {"id": "i3", "area": "Velachery", "latitude": "bad", "longitude": "x"}]  # unusable coordinates ignored
    rows = coverage(TEST_PLACES, incidents, radius_m=1500)
    by = {r["place"]: r for r in rows}
    assert by["Tambaram"]["covered"] == "yes" and by["Tambaram"]["incidents_labelled"] == 1
    assert by["Kovalam"]["covered"] == "yes" and by["Kovalam"]["incidents_within_radius"] == 1 and by["Kovalam"]["incidents_labelled"] == 0
    assert by["Velachery"]["covered"] == "no" and by["Velachery"]["nearest_incident_m"] > 1500
    assert by["Nocoords"]["nearest_incident_m"] == ""
    s = summarise(rows)
    assert s["Chengalpattu"] == {"places": 2, "covered": 2, "percent": 100.0}
    assert s["Chennai"]["covered"] == 0 and s["Tiruvallur"]["places"] == 1


# ------------------------------------------------------------------ community form
def form_row(**kw):
    row = {"Timestamp": "2025/03/14 9:12:00 PM", "What happened?": "Chain/phone/bag snatching", "When did it happen (date)": "14/03/2025",
           "Time of day": "night", "Area / locality": "Guduvanchery", "Road or landmark": "Near the railway station",
           "Details (optional, no names or phone numbers)": "Ramesh, 98400 12345 chased them", "Consent": "Yes, I agree"}
    row.update(kw)
    return row


def test_community_form_requires_consent_and_never_copies_free_text():
    result = convert([form_row(), form_row(**{"Consent": ""}, **{"Area / locality": "Urapakkam"}), form_row(**{"Area / locality": ""})], set())
    assert result["skipped_no_consent"] == 1 and result["skipped_incomplete"] == 1 and len(result["rows"]) == 1
    row = result["rows"][0]
    assert (row["category"], row["area"], row["incident_date"], row["time_of_day"]) == ("chain_snatching", "Guduvanchery", "2025-03-14", "night")
    assert "include" not in row, "a person must still review and decide"
    blob = json.dumps(row, ensure_ascii=False)
    assert "Ramesh" not in blob and "98400" not in blob, "free-text details are never imported"
    assert row["url"].startswith("community:") and row["outlet"] == "Community report"


def test_community_form_categories_dates_and_dedupe():
    harass = convert([form_row(**{"What happened?": "Harassment / stalking / molestation"})], set())["rows"][0]
    assert harass["category"] == "harassment" and harass["suggested_sensitive"] == "yes"
    assert convert([form_row(**{"What happened?": "Physical attack or robbery"})], set())["rows"][0]["category"] == "assault"
    assert parse_date("2025-03-14") == parse_date("14/03/2025") == parse_date("14-03-2025") == "2025-03-14" and parse_date("soon") is None
    first = convert([form_row()], set())["rows"][0]
    assert convert([form_row()], {first["id"]})["rows"] == [], "re-importing the same export adds nothing"


def test_consent_wording_and_header_matching():
    from training.community_import import has_consent, pick

    assert all(has_consent(x) for x in ("Yes, I agree", "yes", "I agree", "I consent to this", "TRUE"))
    assert not any(has_consent(x) for x in ("", "No", "I do not agree", "no, I don't consent", "maybe"))
    assert pick(form_row(), "time") == "night", '"Time of day" must win over the "Timestamp" column'
    assert pick({"Timestamp": "2025/03/14 9:12:00 PM"}, "time") == ""
