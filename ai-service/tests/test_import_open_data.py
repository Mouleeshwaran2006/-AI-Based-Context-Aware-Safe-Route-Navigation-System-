import csv
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from training.import_open_data import PRESETS, convert, parse_time

ROOT = Path(__file__).resolve().parent.parent

HEADER = ["ID", "Case Number", "Date", "Block", "Primary Type", "Description", "Latitude", "Longitude"]
ROWS = [
    ["1", "A1", "03/14/2022 10:45:00 PM", "x", "ASSAULT", "SIMPLE", "41.88", "-87.63"],
    ["2", "A2", "03/15/2022 09:05:00 AM", "x", "THEFT", "OVER $500", "41.89", "-87.64"],
    ["3", "A3", "03/16/2022 01:00:00 AM", "x", "NARCOTICS", "POSSESSION", "41.87", "-87.62"],   # not a safety offence
    ["4", "A4", "03/17/2022 02:00:00 PM", "x", "ROBBERY", "ARMED", "", ""],                      # no coordinates
    ["5", "A5", "not a date", "x", "BATTERY", "SIMPLE", "41.86", "-87.61"],                      # bad date
    ["6", "A6", "01/02/2020 11:00:00 PM", "x", "STALKING", "SIMPLE", "41.85", "-87.60"],         # before --since
    ["7", "A7", "06/01/2022 08:30:00 PM", "x", "Sex Offense", "OTHER", "41.84", "-87.59"],       # case-insensitive
]


def make_csv(tmp_path):
    p = tmp_path / "chicago.csv"
    with p.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(HEADER)
        w.writerows(ROWS)
    return p


def test_mapping_filters_and_parsing(tmp_path):
    recs = list(convert(make_csv(tmp_path), PRESETS["chicago"], since=datetime(2021, 1, 1)))
    assert [r["category"] for r in recs] == ["assault", "theft", "harassment"]
    assert recs[0]["timestamp"] == "2022-03-14 22:45:00"   # 12-hour clock converted correctly
    assert recs[1]["timestamp"] == "2022-03-15 09:05:00"
    assert recs[2]["severity"] == 4
    assert recs[0]["longitude"] == -87.63


def test_max_rows_and_time_parser(tmp_path):
    assert len(list(convert(make_csv(tmp_path), PRESETS["chicago"], max_rows=1))) == 1
    assert parse_time("12/31/2023 12:00:00 AM", PRESETS["chicago"]["time_formats"]).hour == 0
    assert parse_time("garbage", PRESETS["chicago"]["time_formats"]) is None


def test_output_feeds_the_cleaning_step(tmp_path):
    out = tmp_path / "raw.csv"
    r = subprocess.run([sys.executable, "-m", "training.import_open_data", "--preset", "chicago", "--input", str(make_csv(tmp_path)), "--output", str(out)], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    assert "Source to cite" in r.stdout and "Do not deploy" in r.stdout
    cleaned = tmp_path / "clean.csv"
    r = subprocess.run([sys.executable, "-m", "app.preprocessing.cleaning", "--input", str(out), "--output", str(cleaned), "--no-bbox"], cwd=ROOT, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    report = json.loads(Path(str(cleaned) + ".report.json").read_text())
    assert report["rows_out"] == 4  # assault, theft, harassment (2022) + stalking (2020): --since not given here
