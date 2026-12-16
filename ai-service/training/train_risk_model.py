"""Train and honestly evaluate the risk models (plan sections 4C, 4D, 5).

    python -m training.train_clustering --input data/processed/incidents.csv   # optional first
    python -m training.train_risk_model --input data/processed/incidents.csv

What it does
  * builds a (cell, month, time-slot) table: features from the PAST, label from the target month
  * temporal split  : train on earlier months, test on the latest months (no future leakage)
  * spatial hold-out: additionally test on map blocks the model never saw (no geographic leakage)
  * compares a history-count baseline, Random Forest and XGBoost
  * picks the decision threshold on a validation month to reach --target-recall (recall on the
    high-risk class matters most for a safety app), then reports precision/recall/F1/ROC-AUC/PR-AUC
  * saves saved_models/risk_model.joblib + model_card.json (metrics, features, data range)

IMPORTANT: results are only as good as your data. Do not quote these numbers unless the
dataset is real and you can state its source.
"""

from __future__ import annotations

import argparse
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    precision_recall_curve,
    precision_recall_fscore_support,
    roc_auc_score,
)
from xgboost import XGBClassifier

from app import config
from app.facilities import load_facilities
from app.features import FEATURE_NAMES
from app.preprocessing.feature_engineering import (
    HISTORY_WINDOW_DAYS,
    add_time_features,
    build_training_table,
)
from training.train_clustering import fit_hotspots

BLOCK_CELLS = 8  # spatial hold-out blocks are 8x8 cells (~2.2 km)


class HistoryBaseline:
    """Predicts risk purely from recent nearby harm: the model every ML model must beat."""

    def fit(self, X, y):
        self.scale_ = max(float(np.percentile(X[:, FEATURE_NAMES.index("wsev_500m")], 99)), 1e-6)
        return self

    def predict_proba(self, X):
        p = np.clip(X[:, FEATURE_NAMES.index("wsev_500m")] / self.scale_, 0, 1)
        return np.column_stack([1 - p, p])


def make_models(seed: int, pos_weight: float) -> Dict[str, Any]:
    return {
        "baseline_history": HistoryBaseline(),
        "random_forest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=3, class_weight="balanced_subsample", n_jobs=-1, random_state=seed
        ),
        "xgboost": XGBClassifier(
            n_estimators=300,
            max_depth=5,
            learning_rate=0.05,
            subsample=0.85,
            colsample_bytree=0.85,
            scale_pos_weight=pos_weight,
            eval_metric="aucpr",
            random_state=seed,
            n_jobs=-1,
        ),
    }


def pick_threshold(y_true: np.ndarray, proba: np.ndarray, target_recall: float) -> float:
    """Highest threshold that still reaches target recall on validation data."""
    if y_true.sum() == 0:
        return 0.5
    precision, recall, thresholds = precision_recall_curve(y_true, proba)
    ok = np.where(recall[:-1] >= target_recall)[0]
    if len(ok) == 0:
        return float(thresholds[0]) if len(thresholds) else 0.5
    best = ok[np.argmax(precision[:-1][ok])]
    return float(thresholds[best])


def evaluate(model, X, y, threshold: float) -> Dict[str, Any]:
    t0 = time.perf_counter()
    proba = model.predict_proba(X)[:, 1]
    ms_per_1000 = (time.perf_counter() - t0) / max(len(X), 1) * 1000 * 1000
    out: Dict[str, Any] = {"n": int(len(y)), "positives": int(y.sum()), "positive_rate": round(float(y.mean()), 4)}
    if y.sum() == 0 or y.sum() == len(y):
        out["note"] = "single-class test set; ranking metrics undefined"
        return out
    out["roc_auc"] = round(float(roc_auc_score(y, proba)), 4)
    out["pr_auc"] = round(float(average_precision_score(y, proba)), 4)
    for label, thr in (("at_0.5", 0.5), ("at_validation_threshold", threshold)):
        pred = (proba >= thr).astype(int)
        p, r, f, _ = precision_recall_fscore_support(y, pred, average="binary", zero_division=0)
        tn, fp, fn, tp = confusion_matrix(y, pred, labels=[0, 1]).ravel()
        out[label] = {
            "threshold": round(float(thr), 4),
            "precision": round(float(p), 4),
            "recall": round(float(r), 4),
            "f1": round(float(f), 4),
            "false_negatives": int(fn),
            "false_positives": int(fp),
        }
    out["inference_ms_per_1000_rows"] = round(ms_per_1000, 2)
    return out


def split_scenarios(table, test_fraction: float, seed: int) -> Tuple[Dict[str, np.ndarray], List[str]]:
    periods = sorted(table.meta["period"].unique())
    n_test = max(1, int(round(len(periods) * test_fraction)))
    if len(periods) - n_test < 2:
        raise ValueError(f"Only {len(periods)} usable months; need at least {n_test + 2} for train/val/test.")
    test_periods = periods[-n_test:]
    val_period = periods[-n_test - 1]
    train_periods = periods[: -n_test]

    meta = table.meta
    block = (meta["cell_i"] // BLOCK_CELLS).astype(str) + "_" + (meta["cell_j"] // BLOCK_CELLS).astype(str)
    blocks = np.array(sorted(block.unique()))
    rng = np.random.default_rng(seed)
    held = set(rng.choice(blocks, size=max(1, int(round(len(blocks) * 0.2))), replace=False))
    in_held = block.isin(held).to_numpy()

    p = meta["period"].to_numpy()
    is_train = np.isin(p, train_periods)
    is_val = p == val_period
    is_test = np.isin(p, test_periods)
    masks = {
        "train": is_train,
        "train_minus_val": is_train & ~is_val,
        "val": is_val,
        "test_temporal": is_test,
        "train_spatial": is_train & ~in_held,
        "train_minus_val_spatial": is_train & ~is_val & ~in_held,
        "val_spatial": is_val & ~in_held,
        "test_spatial": is_test & in_held,
    }
    return masks, test_periods


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--input", type=Path, default=config.INCIDENTS_PATH)
    ap.add_argument("--out-dir", type=Path, default=config.BASE_DIR / "saved_models")
    ap.add_argument("--label-threshold", type=float, default=0.8, help="severity-weighted harm units that make a cell 'high risk' in a month/slot")
    ap.add_argument("--test-fraction", type=float, default=0.2)
    ap.add_argument("--target-recall", type=float, default=0.8)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    raw = pd.read_csv(args.input)
    df = add_time_features(raw)
    df = df[df["timestamp"].notna()].reset_index(drop=True)
    if df.empty:
        raise SystemExit("No rows with a valid timestamp - temporal evaluation needs dates.")

    periods = sorted(df["period"].unique())
    n_target = max(0, len(periods) - 3)
    n_test = max(1, int(round(n_target * args.test_fraction)))
    first_test = periods[3:][-n_test] if n_target else periods[-1]
    train_df = df[df["period"] < first_test]

    try:
        hot = fit_hotspots(train_df.assign(timestamp=train_df["timestamp"]))["hotspots"]
    except ValueError as exc:
        print(f"[warn] hotspot feature disabled: {exc}")
        hot = []

    facilities = load_facilities()
    table = build_training_table(df, hotspots=hot, facilities=facilities, label_threshold=args.label_threshold)
    masks, test_periods = split_scenarios(table, args.test_fraction, args.seed)
    X, y = table.X, table.y
    print(f"Rows: {len(y)} | positive rate {y.mean():.3f} | test months: {test_periods}")

    results: Dict[str, Any] = {"temporal": {}, "temporal_plus_spatial": {}}
    fitted: Dict[str, Any] = {}
    for name in ("baseline_history", "random_forest", "xgboost"):
        for scenario, (tr, trv, va, te) in {
            "temporal": ("train", "train_minus_val", "val", "test_temporal"),
            "temporal_plus_spatial": ("train_spatial", "train_minus_val_spatial", "val_spatial", "test_spatial"),
        }.items():
            if y[masks[tr]].sum() == 0 or y[masks[tr]].sum() == len(y[masks[tr]]):
                results[scenario][name] = {"note": "training split has a single class"}
                continue
            pos_w = float((len(y[masks[trv]]) - y[masks[trv]].sum()) / max(1, y[masks[trv]].sum()))
            m_val = make_models(args.seed, pos_w)[name].fit(X[masks[trv]], y[masks[trv]])
            thr = pick_threshold(y[masks[va]], m_val.predict_proba(X[masks[va]])[:, 1], args.target_recall) if masks[va].any() else 0.5
            pos_w = float((len(y[masks[tr]]) - y[masks[tr]].sum()) / max(1, y[masks[tr]].sum()))
            m = make_models(args.seed, pos_w)[name].fit(X[masks[tr]], y[masks[tr]])
            results[scenario][name] = evaluate(m, X[masks[te]], y[masks[te]], thr)
            if scenario == "temporal":
                fitted[name] = (m, thr)

    ranked = [
        (n, r.get("pr_auc", -1.0)) for n, r in results["temporal"].items() if n in ("random_forest", "xgboost") and "pr_auc" in r
    ]
    if not ranked:
        raise SystemExit("Could not evaluate any ML model (single-class splits). Provide more data or lower --label-threshold.")
    best_name = max(ranked, key=lambda t: t[1])[0]
    baseline_pr = results["temporal"].get("baseline_history", {}).get("pr_auc")
    beats_baseline = baseline_pr is None or results["temporal"][best_name]["pr_auc"] > baseline_pr

    pos_w = float((len(y) - y.sum()) / max(1, y.sum()))
    final = make_models(args.seed, pos_w)[best_name].fit(X, y)  # refit on all rows for deployment
    ref_end = df["timestamp"].max()
    bundle = {
        "model": final,
        "algorithm": best_name,
        "features": FEATURE_NAMES,
        "hotspots": hot,
        "facilities_used": facilities.size > 0,
        "history_window_days": HISTORY_WINDOW_DAYS,
        "reference_end_day": float((ref_end - pd.Timestamp("1970-01-01")).total_seconds() / 86400.0),
        "label_threshold": args.label_threshold,
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }
    args.out_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, args.out_dir / "risk_model.joblib")

    card = {
        "selected_model": best_name,
        "beats_history_baseline_on_pr_auc": bool(beats_baseline),
        "data": {
            "input": str(args.input),
            "incidents": int(len(df)),
            "date_range": [str(df["timestamp"].min()), str(ref_end)],
            "training_rows": int(len(y)),
            "positive_rate": round(float(y.mean()), 4),
        },
        "label_definition": f"cell(~275 m) x month x time-slot is high-risk if severity-weighted incidents >= {args.label_threshold}; features use only the preceding {HISTORY_WINDOW_DAYS} days",
        "features": FEATURE_NAMES,
        "results": results,
        "caveats": [
            "Metrics are only meaningful if the dataset is real and representative.",
            "Reported crime reflects reporting rates as well as true risk.",
            "Spatial results show how the model behaves on areas it has not seen.",
        ],
    }
    (args.out_dir / "model_card.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    print(json.dumps(card["results"], indent=2))
    print(f"\nSelected: {best_name} (beats baseline: {beats_baseline}). Saved to {args.out_dir / 'risk_model.joblib'}")
    if not beats_baseline:
        print("[warn] The ML model does not beat the simple history baseline on this data. Prefer the rule-based model.")


if __name__ == "__main__":
    main()
