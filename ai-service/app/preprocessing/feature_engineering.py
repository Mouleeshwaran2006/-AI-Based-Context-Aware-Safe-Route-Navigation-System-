"""Feature engineering for the training pipeline (plan section 3.2).

``add_time_features`` enriches a cleaned incident table.
``build_training_table`` creates the supervised dataset used by training/train_risk_model.py:

  one row = (grid cell, month, time slot)
  features = computed ONLY from incidents in the history window BEFORE that month
  label    = 1 if that cell had enough severity-weighted incidents in that month and slot

Because features only look backwards and the label looks at the target month, the model
learns to predict *future* risk from *past* data - this is the labelling strategy for an
unlabelled crime dataset, and it avoids temporal leakage by construction.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from app.features import FEATURE_NAMES, SAFE_CATEGORY, category_weight, compute_point_features
from app.risk_model import IncidentSet

CELL_STEP_DEG = 0.0025  # ~275 m
SLOT_REP_HOUR = {"day": 12.0, "evening": 18.5, "night": 22.0}
HISTORY_WINDOW_DAYS = 183
HISTORY_WINDOW_MONTHS = 6


def hour_to_train_slot(hour: float) -> str:
    h = hour % 24
    if 6 <= h < 17:
        return "day"
    if 17 <= h < 20:
        return "evening"
    return "night"


def add_time_features(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    ts = pd.to_datetime(df["timestamp"], errors="coerce")
    df["timestamp"] = ts
    df["hour_f"] = pd.to_numeric(df["hour"], errors="coerce").fillna(ts.dt.hour)
    df["dow"] = ts.dt.dayofweek
    df["month"] = ts.dt.month
    df["is_night"] = ((df["hour_f"] >= 20) | (df["hour_f"] < 5)).astype(int)
    df["slot"] = df["hour_f"].map(lambda h: hour_to_train_slot(h) if pd.notna(h) else "day")
    df["period"] = ts.dt.to_period("M")
    df["cell_i"] = np.floor(df["latitude"] / CELL_STEP_DEG).astype(int)
    df["cell_j"] = np.floor(df["longitude"] / CELL_STEP_DEG).astype(int)
    df["harm"] = [
        0.0 if c == SAFE_CATEGORY else category_weight(c) * s / 5.0
        for c, s in zip(df["category"], df["severity"])
    ]
    return df


def df_to_incident_set(df: pd.DataFrame) -> IncidentSet:
    epoch = pd.Timestamp("1970-01-01")
    days = ((df["timestamp"] - epoch).dt.total_seconds() / 86400.0).to_numpy(dtype=float)
    weights = np.array([category_weight(c) for c in df["category"]], dtype=float)
    return IncidentSet(
        ids=df["id"].astype(str).tolist() if "id" in df else [str(i) for i in range(len(df))],
        lat=df["latitude"].to_numpy(dtype=float),
        lng=df["longitude"].to_numpy(dtype=float),
        severity=df["severity"].to_numpy(dtype=float),
        weight=weights,
        slot_hour=df["hour_f"].to_numpy(dtype=float),
        is_safe=(df["category"] == SAFE_CATEGORY).to_numpy(),
        records=[],
        base_weight=weights.copy(),
        days=days,
    )


@dataclass
class TrainingTable:
    X: np.ndarray
    y: np.ndarray
    meta: pd.DataFrame  # period, slot, cell_i, cell_j, lat, lng


def build_training_table(
    df: pd.DataFrame,
    hotspots: Optional[List[Dict]] = None,
    facilities=None,
    label_threshold: float = 0.8,
    history_months: int = HISTORY_WINDOW_MONTHS,
    min_history_periods: int = 3,
    periods: Optional[List[pd.Period]] = None,
    max_rows_per_period_slot: int = 4000,
    seed: int = 7,
) -> TrainingTable:
    """df must already have add_time_features() applied and non-null timestamps."""
    rng = np.random.default_rng(seed)
    df = df[df["timestamp"].notna() & (df["category"] != SAFE_CATEGORY)].copy()
    all_periods = sorted(df["period"].unique())
    target_periods = periods if periods is not None else all_periods[min_history_periods:]

    rows_X, rows_y, rows_meta = [], [], []
    for period in target_periods:
        start = period.start_time
        window_start = start - pd.DateOffset(months=history_months)
        history = df[(df["timestamp"] < start) & (df["timestamp"] >= window_start)]
        if history.empty:
            continue
        hist_set = df_to_incident_set(history)
        current = df[df["period"] == period]

        # candidate cells: any cell (or neighbour) with history, plus every cell with a target-period incident
        hist_cells = set(zip(history["cell_i"], history["cell_j"]))
        candidates = set()
        for ci, cj in hist_cells:
            for di in (-1, 0, 1):
                for dj in (-1, 0, 1):
                    candidates.add((ci + di, cj + dj))
        candidates |= set(zip(current["cell_i"], current["cell_j"]))
        cells = np.array(sorted(candidates))
        if len(cells) == 0:
            continue

        lat_c = (cells[:, 0] + 0.5) * CELL_STEP_DEG
        lng_c = (cells[:, 1] + 0.5) * CELL_STEP_DEG

        for slot, hour in SLOT_REP_HOUR.items():
            cur_slot = current[current["slot"] == slot]
            harm = cur_slot.groupby(["cell_i", "cell_j"])["harm"].sum()
            lookup = {k: v for k, v in harm.items()}
            y = np.array([1 if lookup.get((int(a), int(b)), 0.0) >= label_threshold else 0 for a, b in cells])

            idx = np.arange(len(cells))
            if len(idx) > max_rows_per_period_slot:  # keep every positive, subsample negatives
                pos = idx[y == 1]
                neg = idx[y == 0]
                room = max(0, max_rows_per_period_slot - len(pos))
                neg = rng.choice(neg, size=min(room, len(neg)), replace=False)
                idx = np.sort(np.concatenate([pos, neg]))

            X = compute_point_features(lat_c[idx], lng_c[idx], hour, hist_set, hotspots, facilities)
            rows_X.append(X)
            rows_y.append(y[idx])
            rows_meta.append(
                pd.DataFrame(
                    {
                        "period": str(period),
                        "slot": slot,
                        "cell_i": cells[idx, 0],
                        "cell_j": cells[idx, 1],
                        "latitude": lat_c[idx],
                        "longitude": lng_c[idx],
                    }
                )
            )

    if not rows_X:
        raise ValueError("Not enough history to build a training table (need several months of timestamped data).")
    return TrainingTable(np.vstack(rows_X), np.concatenate(rows_y), pd.concat(rows_meta, ignore_index=True))
