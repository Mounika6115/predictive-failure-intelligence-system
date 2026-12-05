"""Inference layer. This is the ONLY place failure probabilities are produced.
The LLM never sees a raw model and never invents a number: it receives this output as a fact sheet."""
from __future__ import annotations

import logging
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from app.ml.domain import HARD_LIMITS, HORIZON_MINUTES, LABELS, METRICS, UNITS, WINDOW
from app.ml.features import BASE_NAMES, FEATURE_NAMES, add_derived, compute_features

log = logging.getLogger(__name__)
MIN_BINS = 6   # below this we refuse to predict (not enough history)


class Predictor:
    def __init__(self, bundle: dict):
        self.b = bundle
        self.ens = bundle["ensemble"]
        self.thresholds = bundle["thresholds"]
        self.report = bundle["report"]
        self._medians = {k: float(v) for k, v in bundle["normal_medians"].items()}

    @classmethod
    def load(cls, path: Path) -> "Predictor":
        return cls(joblib.load(path))

    # ---- helpers ----------------------------------------------------------
    def risk_level(self, p: float) -> str:
        if p >= self.thresholds["high"]:
            return "high"
        return "medium" if p >= self.thresholds["medium"] else "low"

    def score_features(self, F: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        return self.ens.predict(F[FEATURE_NAMES].to_numpy())

    def _attribution(self, row: pd.DataFrame, p_full: float) -> list[dict]:
        """Baseline substitution: reset one metric's features to their 'normal' median and see how far
        the failure probability falls. A big drop = that metric is driving the risk."""
        variants = []
        for m in METRICS:
            v = row[BASE_NAMES].copy()
            for col in [c for c in BASE_NAMES if c.startswith(m + "_")]:
                v[col] = self._medians[col]
            variants.append(v)
        mod = add_derived(pd.concat(variants, ignore_index=True))
        p_sub = self.ens.predict(mod.to_numpy())[0]
        out = []
        for m, ps in zip(METRICS, p_sub):
            last, slope = float(row[f"{m}_last"].iloc[0]), float(row[f"{m}_slope"].iloc[0])
            out.append({"metric": m, "label": LABELS[m], "current": round(last, 1), "unit": UNITS[m],
                        "trend_per_min": round(slope, 3), "contribution": round(float(p_full - ps), 4)})
        out.sort(key=lambda d: d["contribution"], reverse=True)
        for f in out:
            direction = "rising" if f["trend_per_min"] > 0.05 else "falling" if f["trend_per_min"] < -0.05 else "steady"
            f["text"] = f"{f['label']} is {f['current']}{f['unit']} and {direction}"
        return out

    def _eta(self, row: pd.DataFrame, p: float) -> dict | None:
        """Trend extrapolation (simple arithmetic, NOT the ML model): minutes until a limit is reached."""
        best = None
        for m in ("cpu", "mem", "disk", "db_pct"):
            last, slope = float(row[f"{m}_last"].iloc[0]), float(row[f"{m}_slope"].iloc[0])
            if slope > 0.01 and last < HARD_LIMITS[m]:
                eta = (HARD_LIMITS[m] - last) / slope
                if eta <= 24 * 60 and (best is None or eta < best["minutes"]):
                    best = {"metric": m, "label": LABELS[m], "minutes": round(eta, 1),
                            "method": "linear trend extrapolation (not ML)"}
        return best if best and p >= self.thresholds["medium"] else None

    # ---- main entry -------------------------------------------------------
    def predict_window(self, bins: pd.DataFrame) -> dict | None:
        """bins: one row per 10 s with columns METRICS (most recent last)."""
        if bins is None or len(bins) < MIN_BINS:
            return None
        feats = compute_features(bins.tail(WINDOW).reset_index(drop=True))
        row = feats.iloc[[-1]]
        p, lo, hi = (float(a[0]) for a in self.score_features(row))
        factors = self._attribution(row, p)
        top = [f for f in factors if f["contribution"] >= 0.01][:3]
        anomaly_score = float(self.b["isolation_forest"].decision_function(row[FEATURE_NAMES].to_numpy())[0])
        coverage = min(1.0, len(bins) / WINDOW)
        width = hi - lo
        return {
            "probability": round(p, 4), "interval_low": round(lo, 4), "interval_high": round(hi, 4),
            "uncertainty": round(width, 4),
            "confidence": round(max(0.0, 1.0 - width) * coverage, 3),
            "confidence_note": "1 - width of the 80% member-disagreement interval, scaled by history coverage",
            "risk_level": self.risk_level(p),
            "horizon_minutes": HORIZON_MINUTES,
            "thresholds": self.thresholds,
            "top_factors": top, "all_factors": factors,
            "eta": self._eta(row, p),
            "anomaly": {"flag": anomaly_score < self.b["anomaly_threshold"], "score": round(anomaly_score, 4),
                        "note": "Isolation Forest trained on healthy behaviour; independent of the failure model"},
            "history_bins": int(len(bins)), "warming_up": len(bins) < WINDOW,
            "model_trained_on": "synthetic data",
        }
