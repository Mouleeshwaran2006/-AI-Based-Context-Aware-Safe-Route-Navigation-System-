"""Smoke tests for the data-science pipeline using SYNTHETIC data.

The synthetic generator exists only to prove the code runs end to end and has no
train/serve mismatch. It says NOTHING about real-world accuracy.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("sklearn")
pytest.importorskip("xgboost")
pytest.importorskip("joblib")

ROOT = Path(__file__).resolve().parent.parent


def synthetic_raw_csv(path: Path, n: int = 1800, seed: int = 3) -> None:
    rng = np.random.default_rng(seed)
    hot = [(13.06, 80.25), (13.00, 80.22), (13.10, 80.28)]
    rows = []
    start = pd.Timestamp("2024-01-01")
    for i in range(n):
        if rng.random() < 0.7:
            c = hot[rng.integers(0, len(hot))]
            lat, lng = rng.normal(c[0], 0.004), rng.normal(c[1], 0.004)
            hour = int(rng.choice([20, 21, 22, 23, 1, 2, 18, 19]))
            cat = rng.choice(["harassment", "chain_snatching", "assault"])
        else:
            lat, lng = rng.uniform(12.95, 13.15), rng.uniform(80.18, 80.32)
            hour = int(rng.integers(6, 18))
            cat = rng.choice(["crowded_theft", "poor_lighting", "accident_blackspot"])
        ts = start + pd.Timedelta(days=int(rng.integers(0, 540)), hours=hour, minutes=int(rng.integers(0, 59)))
        rows.append({"Latitude": lat, "Longitude": lng, "Crime Type": cat, "Date": ts.strftime("%Y-%m-%d %H:%M:%S"), "Severity": int(rng.integers(2, 6))})
    # add dirt the cleaner must remove
    rows += [{"Latitude": 999, "Longitude": 80, "Crime Type": "theft", "Date": "2024-02-02", "Severity": 3}] * 3
    rows += [rows[0]] * 5
    pd.DataFrame(rows).to_csv(path, index=False)


def run(*args, cwd=ROOT):
    return subprocess.run([sys.executable, *args], cwd=cwd, capture_output=True, text=True, timeout=600)


def test_end_to_end_pipeline(tmp_path):
    raw = tmp_path / "raw.csv"
    processed = tmp_path / "incidents.csv"
    out = tmp_path / "models"
    synthetic_raw_csv(raw)

    r = run("-m", "app.preprocessing.cleaning", "--input", str(raw), "--output", str(processed))
    assert r.returncode == 0, r.stderr
    report = json.loads(Path(str(processed) + ".report.json").read_text())
    assert report["dropped_invalid_coordinates"] == 3
    assert report["dropped_duplicates"] >= 5

    r = run("-m", "training.train_clustering", "--input", str(processed), "--out-dir", str(out), "--k-max", "8")
    assert r.returncode == 0, r.stderr
    hot = json.loads((out / "hotspots.json").read_text())["hotspots"]
    assert len(hot) >= 2
    assert (out / "hotspots_map.html").exists()

    r = run("-m", "training.train_risk_model", "--input", str(processed), "--out-dir", str(out))
    assert r.returncode == 0, r.stderr + r.stdout[-500:]
    card = json.loads((out / "model_card.json").read_text())
    assert card["selected_model"] in {"random_forest", "xgboost"}
    assert "temporal_plus_spatial" in card["results"]
    assert (out / "risk_model.joblib").exists()

    # The API must be able to load and use the trained bundle (train/serve parity)
    import importlib
    from app import config
    import app.main as main

    config.MODEL_PATH = out / "risk_model.joblib"
    config.HOTSPOTS_PATH = out / "hotspots.json"
    config.INCIDENTS_PATH = processed
    config.INTERNAL_API_KEY = ""
    importlib.reload(main)
    main.build_state()
    assert main.state.model.model_type.startswith("ml_")
    coords = [{"latitude": 13.0 + i * 0.002, "longitude": 80.22 + i * 0.002} for i in range(40)]
    res = main.assess_route(main.AssessRequest(routes=[main.RoutePayload(id="a", name="A", durationSeconds=600, coordinates=coords)], hour=22))
    assert 0 <= res["routes"][0]["safetyScore"] <= 100
    assert res["modelType"].startswith("ml_")
