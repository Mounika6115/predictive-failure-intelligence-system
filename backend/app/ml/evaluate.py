"""Evaluation helpers: ranking metrics, calibration, alert quality (false alarms/hour, lead time)."""
from __future__ import annotations

import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, precision_recall_curve, roc_auc_score

from app.ml.domain import STEP_SECONDS


def choose_thresholds(y: np.ndarray, p: np.ndarray, prec_med: float = 0.5, prec_high: float = 0.8) -> dict:
    """Pick Medium/High cut-offs on VALIDATION data from precision targets (not by gut feeling)."""
    prec, rec, thr = precision_recall_curve(y, p)
    prec, rec = prec[:-1], rec[:-1]

    def first(target: float, default: float) -> float:
        ok = np.flatnonzero((prec >= target) & (rec > 0.02))
        return float(thr[ok[0]]) if len(ok) else default

    med, high = max(first(prec_med, 0.35), 0.10), first(prec_high, 0.65)   # floor keeps "Medium" meaningful
    if high <= med:
        high = min(0.99, med + 0.15)
    return {"medium": round(med, 4), "high": round(high, 4),
            "rule": f"medium = lowest score with val precision>={prec_med}; high = lowest with precision>={prec_high}"}


def episodes(mask: np.ndarray, min_gap: int = 30) -> int:
    """Count alert episodes (a new one starts after `min_gap` quiet bins)."""
    idx = np.flatnonzero(mask)
    if len(idx) == 0:
        return 0
    return int(1 + (np.diff(idx) > min_gap).sum())


def ranking_metrics(y: np.ndarray, p: np.ndarray) -> dict:
    return {"pr_auc": round(float(average_precision_score(y, p)), 4),
            "roc_auc": round(float(roc_auc_score(y, p)), 4),
            "brier": round(float(brier_score_loss(y, np.clip(p, 0, 1))), 4),
            "positive_rate": round(float(y.mean()), 4)}


def at_threshold(y: np.ndarray, p: np.ndarray, thr: float) -> dict:
    pred = p >= thr
    tp, fp, fn = int((pred & (y == 1)).sum()), int((pred & (y == 0)).sum()), int((~pred & (y == 1)).sum())
    return {"threshold": round(float(thr), 4),
            "precision": round(tp / max(tp + fp, 1), 4), "recall": round(tp / max(tp + fn, 1), 4)}


def alert_quality(runs, probs: list[np.ndarray], thr: float) -> dict:
    """False alarms per hour on healthy runs, and detection/lead time on failing runs."""
    healthy_hours, false_eps, leads, failing = 0.0, 0, [], 0
    for run, p in zip(runs, probs):
        hit = p >= thr
        if run.failure_index is None:
            healthy_hours += len(p) * STEP_SECONDS / 3600
            false_eps += episodes(hit)
        else:
            failing += 1
            idx = np.flatnonzero(hit)
            if len(idx):
                leads.append((len(p) - idx[0]) * STEP_SECONDS / 60.0)     # minutes before failure
    leads_arr = np.array(leads) if leads else np.array([0.0])
    return {"false_alarms_per_hour": round(false_eps / max(healthy_hours, 1e-9), 3),
            "failing_runs": failing, "detected_runs": len(leads),
            "detection_rate": round(len(leads) / max(failing, 1), 3),
            "median_lead_minutes": round(float(np.median(leads_arr)), 1),
            "p10_lead_minutes": round(float(np.percentile(leads_arr, 10)), 1)}


def reliability_curve(y: np.ndarray, p: np.ndarray, bins: int = 8) -> list[dict]:
    edges = np.unique(np.quantile(p, np.linspace(0, 1, bins + 1)))
    out = []
    for lo, hi in zip(edges[:-1], edges[1:]):
        sel = (p >= lo) & ((p <= hi) if hi == edges[-1] else (p < hi))
        if sel.sum() >= 20:
            out.append({"mean_predicted": round(float(p[sel].mean()), 3),
                        "observed_rate": round(float(y[sel].mean()), 3), "n": int(sel.sum())})
    return out
