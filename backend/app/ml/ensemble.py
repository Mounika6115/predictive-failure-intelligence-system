"""Bagged, calibrated gradient-boosting ensemble.

Uncertainty comes from two honest sources:
  * disagreement between the 10 bootstrap-trained members (10th..90th percentile)
  * isotonic calibration, so a score of 0.7 behaves like ~70 % observed frequency on validation data
"""
from __future__ import annotations

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression


class FailureEnsemble:
    def __init__(self, n_members: int = 10, seed: int = 0):
        self.n_members = n_members
        self.seed = seed
        self.models: list[HistGradientBoostingClassifier] = []
        self.calibrator: IsotonicRegression | None = None

    def fit(self, runs_xy: list[tuple[np.ndarray, np.ndarray]]) -> "FailureEnsemble":
        """runs_xy: one (X, y) per training RUN. Bootstrapping whole runs avoids leakage between members."""
        rng = np.random.default_rng(self.seed)
        self.models = []
        for b in range(self.n_members):
            pick = rng.integers(0, len(runs_xy), len(runs_xy))
            X = np.vstack([runs_xy[i][0] for i in pick])
            y = np.concatenate([runs_xy[i][1] for i in pick])
            clf = HistGradientBoostingClassifier(max_iter=120, learning_rate=0.08, max_depth=6,
                                                 l2_regularization=1.0, random_state=self.seed + b)
            self.models.append(clf.fit(X, y))
        return self

    def _members(self, X: np.ndarray) -> np.ndarray:
        return np.vstack([m.predict_proba(X)[:, 1] for m in self.models])      # (members, n)

    def calibrate(self, X: np.ndarray, y: np.ndarray) -> None:
        raw = self._members(X).mean(axis=0)
        self.calibrator = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(raw, y)

    def predict(self, X: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Returns (probability, lower 80 % bound, upper 80 % bound), all calibrated."""
        members = self._members(X)
        cal = (lambda a: self.calibrator.predict(a)) if self.calibrator else (lambda a: a)
        p = cal(members.mean(axis=0))
        lo = cal(np.percentile(members, 10, axis=0))
        hi = cal(np.percentile(members, 90, axis=0))
        return p, np.minimum(lo, p), np.maximum(hi, p)
