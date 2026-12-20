"""Optional ML scoring layer (XGBoost / Random Forest trained by training/train_risk_model.py).

If ``saved_models/risk_model.joblib`` is missing, or scikit-learn/xgboost/joblib are not
installed, the service silently keeps using the rule-based model and reports that in
``/model-info``. Nothing here is required to run the application.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Dict, Optional

import numpy as np

from app import config
from app.features import FEATURE_NAMES, compute_point_features
from app.risk_model import IncidentSet, RuleBasedRiskModel

log = logging.getLogger("safe-route.ml")

ML_WEIGHT = 0.6  # probability from the ML model vs 0.4 from the interpretable rules
DEFAULT_HISTORY_WINDOW_DAYS = 183


def load_model_bundle(path: Optional[Path] = None) -> Optional[Dict[str, Any]]:
    model_path = Path(path) if path else config.MODEL_PATH
    if not model_path.exists():
        return None
    try:
        import joblib  # noqa: WPS433 (optional dependency)
    except ImportError:
        log.warning("%s found but joblib is not installed; using rule-based model", model_path)
        return None
    try:
        bundle = joblib.load(model_path)
    except Exception as exc:  # corrupt / version mismatch
        log.warning("Could not load %s (%s); using rule-based model", model_path, exc)
        return None
    if bundle.get("features") != FEATURE_NAMES:
        log.warning("Saved model features do not match this code version; retrain. Using rule-based model.")
        return None
    return bundle


class MLRiskScorer:
    def __init__(self, base: RuleBasedRiskModel, bundle: Dict[str, Any]):
        self.base = base
        self.bundle = bundle
        self.model = bundle["model"]
        self.model_type = f"ml_{bundle.get('algorithm', 'model')}+rules"
        self.hotspots_for_features = bundle.get("hotspots") or []
        self._window_days = float(bundle.get("history_window_days", DEFAULT_HISTORY_WINDOW_DAYS))
        self._ref_day = bundle.get("reference_end_day")

    def _history(self) -> IncidentSet:
        """Same history window the model saw during training (avoids train/serve skew)."""
        inc = self.base.incidents
        if self._ref_day is None or inc.size == 0:
            return inc
        d = inc.days
        keep = np.isnan(d) | ((d <= self._ref_day) & (d >= self._ref_day - self._window_days))
        return inc.subset(keep)

    @property
    def incidents(self) -> IncidentSet:
        return self.base.incidents

    @property
    def facilities(self):
        return self.base.facilities

    @property
    def hotspots(self):
        return self.base.hotspots

    def with_extra(self, extra: IncidentSet) -> "MLRiskScorer":
        return MLRiskScorer(self.base.with_extra(extra), self.bundle)

    def score_points(self, lats: np.ndarray, lngs: np.ndarray, hour: float, mode: str = "DRIVE") -> Dict[str, np.ndarray]:
        rule = self.base.score_points(lats, lngs, hour, mode)
        feats = compute_point_features(lats, lngs, hour, self._history(), self.hotspots_for_features, self.base.facilities)
        proba = self.model.predict_proba(feats)[:, 1]
        blended = ML_WEIGHT * proba + (1.0 - ML_WEIGHT) * rule["risk"]
        blended = np.where(rule["has_data"], np.maximum(config.MIN_KNOWN_AREA_RISK, blended), config.UNKNOWN_AREA_RISK)
        return {**rule, "risk": blended}


def load_hotspots(path: Optional[Path] = None):
    hotspots_path = Path(path) if path else config.HOTSPOTS_PATH
    if not hotspots_path.exists():
        return []
    try:
        data = json.loads(hotspots_path.read_text(encoding="utf-8"))
        return list(data.get("hotspots", []))
    except (OSError, json.JSONDecodeError) as exc:
        log.warning("Could not read hotspots file %s: %s", hotspots_path, exc)
        return []
