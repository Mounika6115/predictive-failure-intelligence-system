"""Scenario generator. ALL data from this module is SYNTHETIC and labelled as such.

Each run is a time series (1 row = 10 s). Failure scenarios ramp one or more metrics
until a hard limit is crossed; the label is 1 for the HORIZON bins before that moment.
"normal" and "near_miss" runs never fail: they contain benign spikes and recoveries,
which are the hard negatives that stop the model from just learning "high CPU = bad".
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from app.ml.domain import HARD_LIMITS, HORIZON, METRICS, latency_model

FAILURE_SCENARIOS = ("memory_leak", "cpu_saturation", "db_exhaustion", "disk_fill", "latency_spiral")
SCENARIOS = ("normal", "near_miss") + FAILURE_SCENARIOS
N_STEPS = 540  # 90 minutes


@dataclass
class Run:
    run_id: int
    scenario: str
    data: pd.DataFrame          # columns = METRICS
    label: np.ndarray           # 1 = failure within HORIZON bins
    failure_index: int | None   # None for non-failing runs
    source: str = "synthetic"


def _baseline(rng: np.random.Generator, n: int) -> dict[str, np.ndarray]:
    t = np.arange(n)
    daily = np.sin(2 * np.pi * (t + rng.uniform(0, n)) / rng.uniform(300, 700))
    cpu = rng.uniform(15, 40) + 8 * daily + rng.normal(0, 3, n)
    for _ in range(rng.integers(0, 6)):                      # benign spikes (cron job, deploy...)
        s, w = rng.integers(0, n - 10), rng.integers(2, 8)
        cpu[s:s + w] += rng.uniform(15, 40)
    mem = rng.uniform(35, 60) + np.cumsum(rng.normal(0, 0.08, n)) + 2 * daily
    mem += ((t % rng.integers(40, 90)) / 80.0) * rng.uniform(2, 6)   # GC sawtooth
    disk = rng.uniform(30, 65) + t * rng.uniform(0, 0.002) + rng.normal(0, 0.05, n)
    db = rng.uniform(10, 35) + 6 * daily + rng.normal(0, 2, n)
    return {"cpu": np.clip(cpu, 1, 92), "mem": np.clip(mem, 5, 90), "disk": np.clip(disk, 5, 90),
            "db_pct": np.clip(db, 0, 90)}


def _ramp(n: int, start: int, end: int, amount: float, power: float = 1.0) -> np.ndarray:
    frac = np.clip((np.arange(n) - start) / max(end - start, 1), 0.0, 1.0)
    return amount * frac ** power


def _finish(m: dict[str, np.ndarray], rng: np.random.Generator, extra_lat: np.ndarray | float = 1.0) -> pd.DataFrame:
    cpu = np.clip(m["cpu"], 0, 100)
    mem = np.clip(m["mem"], 0, 100)
    disk = np.clip(m["disk"], 0, 100)
    db = np.clip(m["db_pct"], 0, 100)
    lat = latency_model(cpu, mem, db) * extra_lat * rng.lognormal(0, 0.10, len(cpu))
    return pd.DataFrame({"cpu": cpu, "mem": mem, "disk": disk, "latency_ms": lat, "db_pct": db})


def _first_failure(df: pd.DataFrame) -> int | None:
    bad = np.zeros(len(df), dtype=bool)
    for m, limit in HARD_LIMITS.items():
        bad |= (df[m].rolling(3).min() >= limit).to_numpy()
    idx = np.flatnonzero(bad)
    return int(idx[0]) if len(idx) else None


def make_run(scenario: str, rng: np.random.Generator, run_id: int = 0) -> Run:
    n = N_STEPS
    f = int(rng.integers(160, n - 20))          # planned failure point
    m = _baseline(rng, n + 10)
    extra = 1.0
    if scenario == "memory_leak":
        s = f - int(rng.integers(120, min(f - 10, 420)))
        m["mem"] = m["mem"] + _ramp(n + 10, s, f, 101.0 - m["mem"][f], rng.uniform(1.0, 1.3))
    elif scenario == "cpu_saturation":
        s = f - int(rng.integers(30, 130))
        m["cpu"] = m["cpu"] + _ramp(n + 10, s, f, 102.0 - m["cpu"][f], rng.uniform(1.0, 1.6))
    elif scenario == "db_exhaustion":
        s = f - int(rng.integers(40, 200))
        m["db_pct"] = m["db_pct"] + _ramp(n + 10, s, f, 103.0 - m["db_pct"][f], rng.uniform(1.0, 1.5))
        m["cpu"] = m["cpu"] + _ramp(n + 10, s, f, rng.uniform(5, 25))
    elif scenario == "disk_fill":
        s = f - int(rng.integers(130, min(f - 5, 450)))
        m["disk"] = m["disk"] + _ramp(n + 10, s, f, 100.5 - m["disk"][f])
    elif scenario == "latency_spiral":      # retry storm: everything degrades together
        s = f - int(rng.integers(60, 200))
        m["cpu"] = m["cpu"] + _ramp(n + 10, s, f, rng.uniform(95, 98) - m["cpu"][f])
        m["db_pct"] = m["db_pct"] + _ramp(n + 10, s, f, rng.uniform(92, 99) - m["db_pct"][f])
        m["mem"] = m["mem"] + _ramp(n + 10, s, f, rng.uniform(88, 93) - m["mem"][f])
        extra = 1.0 + _ramp(n + 10, s, f, rng.uniform(1.0, 2.5))
    elif scenario == "near_miss":           # load rises, then recovers: must NOT be flagged as failure
        key = rng.choice(["cpu", "db_pct", "mem"])
        s, e = f - int(rng.integers(40, 150)), f + int(rng.integers(20, 80))
        peak = rng.uniform(82, 91) if key != "mem" else rng.uniform(84, 91)
        tri = 1.0 - np.abs(2 * np.clip((np.arange(n + 10) - s) / max(e - s, 1), 0, 1) - 1)
        m[key] = np.minimum(m[key] + tri * max(peak - m[key][f], 0), peak + 3)   # a near miss must stay below the limit
    elif scenario != "normal":
        raise ValueError(f"unknown scenario {scenario}")

    df = _finish(m, rng, extra)
    fail = _first_failure(df) if scenario in FAILURE_SCENARIOS else None
    if scenario in FAILURE_SCENARIOS:
        fail = fail if fail is not None else f
        df = df.iloc[:fail].reset_index(drop=True)   # series ends when the system fails
    else:
        df = df.iloc[:n].reset_index(drop=True)
    label = np.zeros(len(df), dtype=int)
    if fail is not None:
        label[max(0, fail - HORIZON):] = 1
    return Run(run_id, scenario, df[list(METRICS)], label, fail)


def generate_dataset(runs_per_scenario: int = 40, seed: int = 42) -> list[Run]:
    rng = np.random.default_rng(seed)
    runs: list[Run] = []
    for sc in SCENARIOS:
        for _ in range(runs_per_scenario):
            runs.append(make_run(sc, rng, run_id=len(runs)))
    return runs
