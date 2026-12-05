"""Shared constants and the *documented load model* used by both the synthetic
data generator and the what-if simulator (so they agree about physics)."""
from __future__ import annotations

import numpy as np

METRICS = ("cpu", "mem", "disk", "latency_ms", "db_pct")
STEP_SECONDS = 10      # one "bin" = 10 s of wall-clock time
WINDOW = 30            # model looks at the last 30 bins (5 minutes)
HORIZON = 90           # predicts "failure within next 90 bins" (15 minutes)
HORIZON_MINUTES = HORIZON * STEP_SECONDS // 60

# A run counts as FAILED when a metric stays at/over its limit for 3 consecutive bins.
HARD_LIMITS = {"cpu": 98.0, "mem": 97.0, "disk": 98.0, "db_pct": 100.0, "latency_ms": 2000.0}
LABELS = {"cpu": "CPU usage", "mem": "Memory usage", "disk": "Disk usage",
          "latency_ms": "Response time", "db_pct": "Database connections"}
UNITS = {"cpu": "%", "mem": "%", "disk": "%", "latency_ms": " ms", "db_pct": "%"}


def latency_model(cpu, mem, db_pct):
    """Response time (ms) as a function of load. Simple queueing-style curve:
    - CPU: M/M/1-like blow-up as utilisation -> 100 %
    - DB: contention penalty once the pool is >70 % used
    - Memory: swap/GC penalty once RAM is >85 % used
    """
    u = np.clip(np.asarray(cpu, dtype=float) / 100.0, 0.0, 0.98)
    lat = 70.0 / (1.0 - 0.92 * u)
    lat = lat * (1.0 + 4.0 * np.clip(np.asarray(db_pct, dtype=float) / 100.0 - 0.7, 0.0, None))
    lat = lat * (1.0 + 6.0 * np.clip((np.asarray(mem, dtype=float) - 85.0) / 15.0, 0.0, None))
    return lat
