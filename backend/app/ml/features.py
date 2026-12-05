"""Rolling-window feature engineering.

The SAME function is used for training (whole run at once) and live inference
(last row of the current window) so there is no train/serve skew.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.ml.domain import HARD_LIMITS, METRICS, STEP_SECONDS, WINDOW

STATS = ("last", "mean", "std", "max", "slope")
BASE_NAMES = [f"{m}_{s}" for m in METRICS for s in STATS]
DERIVED_NAMES = ["max_util", "min_eta_min"]
FEATURE_NAMES = BASE_NAMES + DERIVED_NAMES
CAPACITY_METRICS = ("cpu", "mem", "disk", "db_pct")   # metrics with a hard ceiling
ETA_CAP = 180.0                                       # minutes


def _slope_kernel(w: int) -> np.ndarray:
    i = np.arange(w, dtype=float)
    c = i - i.mean()
    return c / (c ** 2).sum()          # least-squares slope = window @ kernel


def compute_features(df: pd.DataFrame, window: int = WINDOW) -> pd.DataFrame:
    """df has one row per bin and columns METRICS. Returns one feature row per input row.
    The start of the series is padded with its first value so every row has a full window."""
    kernel = _slope_kernel(window)
    out: dict[str, np.ndarray] = {}
    for m in METRICS:
        x = df[m].to_numpy(dtype=float)
        xp = np.concatenate([np.full(window - 1, x[0]), x])
        win = np.lib.stride_tricks.sliding_window_view(xp, window)
        out[f"{m}_last"] = x
        out[f"{m}_mean"] = win.mean(axis=1)
        out[f"{m}_std"] = win.std(axis=1)
        out[f"{m}_max"] = win.max(axis=1)
        out[f"{m}_slope"] = (win @ kernel) * 60.0 / STEP_SECONDS   # units per MINUTE
    return add_derived(pd.DataFrame(out, index=df.index)[BASE_NAMES])


def add_derived(base: pd.DataFrame) -> pd.DataFrame:
    """Metric-agnostic features: highest utilisation, and minutes until ANY metric reaches its hard limit
    if its current trend continues. These let the model generalise to failure types it has not seen."""
    out = base.copy()
    out["max_util"] = np.max([base[f"{m}_last"].to_numpy() for m in CAPACITY_METRICS], axis=0)
    etas = []
    for m in CAPACITY_METRICS:
        last, slope = base[f"{m}_last"].to_numpy(), base[f"{m}_slope"].to_numpy()
        eta = np.where(slope > 0.005, (HARD_LIMITS[m] - last) / np.maximum(slope, 1e-6), ETA_CAP)
        etas.append(np.clip(eta, 0.0, ETA_CAP))
    out["min_eta_min"] = np.min(etas, axis=0)
    return out[FEATURE_NAMES]
