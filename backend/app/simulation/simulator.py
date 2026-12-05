"""What-if simulator. Builds a synthetic 5-minute window from slider values and runs it through
the SAME feature pipeline and ML model as live data. Outputs are always labelled simulated.

Documented load model (all assumptions are explicit):
  effective CPU    = cpu * traffic^0.85            (capped at 99.5)
  effective DB     = connections * traffic^0.7     (capped at the pool maximum)
  effective memory = mem + 4 * (traffic - 1)       (more sessions -> more RAM)
  latency          = app.ml.domain.latency_model(cpu, mem, db)  (queueing curve)
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np
import pandas as pd

from app.ml.domain import METRICS, WINDOW
from app.ml.features import compute_features
from app.ml.domain import latency_model

SWEEP = [round(x, 2) for x in np.arange(0.5, 3.01, 0.25)]


@dataclass
class Scenario:
    cpu_pct: float
    mem_pct: float
    db_connections: float
    traffic_multiplier: float = 1.0
    disk_pct: float = 50.0
    trend: Literal["steady", "rising"] = "steady"


def effective_state(sc: Scenario, db_max: int) -> dict:
    t = max(sc.traffic_multiplier, 0.01)
    return {"cpu": float(min(sc.cpu_pct * t ** 0.85, 99.5)),
            "mem": float(min(sc.mem_pct + 4.0 * (t - 1.0), 99.0)),
            "disk": float(sc.disk_pct),
            "db_pct": float(min(sc.db_connections * t ** 0.7 / max(db_max, 1) * 100.0, 100.0))}


def build_window(sc: Scenario, db_max: int, start: dict | None = None, seed: int = 0) -> pd.DataFrame:
    target = effective_state(sc, db_max)
    start = start or {k: v for k, v in effective_state(Scenario(sc.cpu_pct, sc.mem_pct, sc.db_connections, 1.0, sc.disk_pct), db_max).items()}
    rng = np.random.default_rng(seed)
    n = WINDOW
    frac = np.linspace(0, 1, n) if sc.trend == "rising" else np.ones(n)
    cols = {}
    for m, noise in (("cpu", 1.0), ("mem", 0.2), ("disk", 0.02), ("db_pct", 0.8)):
        base = start[m] if sc.trend == "rising" else target[m]
        cols[m] = np.clip(base + (target[m] - base) * frac + rng.normal(0, noise, n), 0, 100)
    cols["latency_ms"] = latency_model(cols["cpu"], cols["mem"], cols["db_pct"]) * rng.lognormal(0, 0.05, n)
    return pd.DataFrame(cols)[list(METRICS)]


def _evaluate(predictor, windows: list[pd.DataFrame]) -> list[dict]:
    rows = [compute_features(w).iloc[[-1]] for w in windows]
    F = pd.concat(rows, ignore_index=True)
    p, lo, hi = predictor.score_features(F)
    return [{"probability": round(float(a), 4), "interval_low": round(float(b), 4), "interval_high": round(float(c), 4),
             "risk_level": predictor.risk_level(float(a))} for a, b, c in zip(p, lo, hi)]


def simulate(predictor, current: dict | None, sc: Scenario, db_max: int) -> dict:
    cur = current or {"cpu": 30.0, "mem": 50.0, "disk": 50.0, "db_connections": 20.0}
    base_sc = Scenario(cur["cpu"], cur["mem"], cur.get("db_connections", 20.0), 1.0, cur.get("disk", 50.0), "steady")
    base_win = build_window(base_sc, db_max)
    scen_win = build_window(sc, db_max, start=effective_state(base_sc, db_max))
    sweep_wins = [build_window(Scenario(sc.cpu_pct, sc.mem_pct, sc.db_connections, t, sc.disk_pct, sc.trend), db_max,
                               start=effective_state(base_sc, db_max)) for t in SWEEP]
    res = _evaluate(predictor, [base_win, scen_win] + sweep_wins)
    base, scen, sweep = res[0], res[1], res[2:]

    def describe(win: pd.DataFrame, r: dict) -> dict:
        last = win.iloc[-1]
        return {**r, "conditions": {m: round(float(last[m]), 1) for m in METRICS}}

    return {
        "simulated": True,
        "label": "SIMULATED: synthetic window run through the same ML model; not live data",
        "baseline": describe(base_win, base), "scenario": describe(scen_win, scen),
        "delta_probability": round(scen["probability"] - base["probability"], 4),
        "sweep": [{"traffic_multiplier": t, **r} for t, r in zip(SWEEP, sweep)],
        "assumptions": ["effective CPU = cpu * traffic^0.85", "effective DB connections = conns * traffic^0.7",
                        "effective memory = mem + 4 * (traffic - 1)", "latency from a queueing-style load model"],
    }
