"""Background loop: collect -> store -> resample -> predict -> alert -> broadcast.

Two modes share one pipeline:
  live   : real psutil/probe samples
  replay : a SYNTHETIC failure scenario is fed in (clearly labelled) so you can watch a failure
           develop and be predicted without crashing your machine.
"""
from __future__ import annotations

import asyncio
import logging
import time
from collections import deque

import numpy as np
import pandas as pd

from app.collectors.system import SystemCollector
from app.config import Settings
from app.ml.domain import METRICS, STEP_SECONDS, WINDOW
from app.ml.predictor import Predictor
from app.ml.synthetic import FAILURE_SCENARIOS, make_run
from app.storage.db import Repository

log = logging.getLogger(__name__)
ALERT_COOLDOWN = 90.0
RANK = {"low": 0, "medium": 1, "high": 2}


def resample_bins(rows: list[dict]) -> pd.DataFrame:
    """Raw samples (any interval) -> 10-second bins, the resolution the model was trained on."""
    df = pd.DataFrame(rows)
    df.index = pd.to_datetime(df["ts"], unit="s")
    return df[list(METRICS)].resample(f"{STEP_SECONDS}s").mean().ffill().dropna().tail(WINDOW)


class MonitorService:
    def __init__(self, settings: Settings, repo: Repository, predictor: Predictor):
        self.s, self.repo, self.predictor = settings, repo, predictor
        self.collector = SystemCollector(settings)
        self.live_raw: deque[dict] = deque(maxlen=900)
        self.replay_raw: deque[dict] = deque(maxlen=900)
        self.replay: dict | None = None
        self.latest: dict | None = None
        self.latest_row: dict | None = None
        self.clients: set = set()
        self._last_risk, self._last_alert = "low", 0.0
        self._task: asyncio.Task | None = None

    # ---- mode control -----------------------------------------------------
    @property
    def mode(self) -> str:
        return "replay" if self.replay else "live"

    @property
    def raw(self) -> deque:
        return self.replay_raw if self.replay else self.live_raw

    def start_replay(self, scenario: str, seed: int | None = None) -> dict:
        if scenario not in FAILURE_SCENARIOS:
            raise ValueError(f"scenario must be one of {FAILURE_SCENARIOS}")
        run = make_run(scenario, np.random.default_rng(seed if seed is not None else int(time.time())))
        start = max(WINDOW, len(run.data) - 150)        # keep the demo to ~2.5 minutes
        t0 = time.time() - start * STEP_SECONDS
        self.replay_raw.clear()
        for i in range(start):                          # prefill history so the model has context
            self.replay_raw.append(self._replay_row(run, i, t0))
        self.replay = {"run": run, "i": start, "t0": t0, "scenario": scenario, "end_ticks": 0}
        self._last_risk = "low"
        log.info("Replay started: %s (%d steps to failure)", scenario, len(run.data) - start)
        return {"scenario": scenario, "steps_total": len(run.data) - start}

    def stop_replay(self) -> None:
        self.replay = None
        self._last_risk = "low"

    def _replay_row(self, run, i: int, t0: float) -> dict:
        r = run.data.iloc[i]
        return {"ts": t0 + i * STEP_SECONDS, "cpu": float(r.cpu), "mem": float(r.mem), "disk": float(r.disk),
                "latency_ms": float(r.latency_ms), "db_pct": float(r.db_pct),
                "db_connections": float(r.db_pct) * self.s.db_max_connections / 100.0, "latency_estimated": 0}

    # ---- one tick ---------------------------------------------------------
    async def tick(self) -> dict:
        new_alerts, event = [], None
        if self.replay:
            rp = self.replay
            if rp["i"] < len(rp["run"].data):
                row = self._replay_row(rp["run"], rp["i"], rp["t0"])
                rp["i"] += 1
                self.replay_raw.append(row)
                self.repo.insert_metric(row, source="replay")
            else:
                row = self.replay_raw[-1]
                rp["end_ticks"] += 1
                if rp["end_ticks"] == 1:
                    event = "FAILURE REACHED in the simulated scenario (demo replay)"
                    new_alerts.append(self.repo.insert_alert("critical", event, "replay"))
                if rp["end_ticks"] > 6:
                    self.stop_replay()
        else:
            try:
                row = await asyncio.to_thread(self.collector.collect)
            except Exception:  # noqa: BLE001 - never let one bad sample stop the loop
                log.exception("Collection failed")
                return {"type": "error", "message": "collection failed"}
            self.live_raw.append(row)
            self.repo.insert_metric(row, source="live")
        self.latest_row = row

        bins = resample_bins(list(self.raw)) if len(self.raw) >= 2 else None
        pred = self.predictor.predict_window(bins) if bins is not None else None
        self.latest = pred
        if pred:
            self.repo.insert_prediction(row["ts"], pred["probability"], pred["risk_level"], self.mode)
            new_alerts += self._maybe_alert(pred)
        return {"type": "tick", "mode": self.mode, "ts": row["ts"],
                "label": "REPLAY of a SYNTHETIC scenario" if self.mode == "replay" else "live system metrics",
                "metrics": {k: (round(v, 2) if isinstance(v, float) else v) for k, v in row.items()},
                "prediction": ({k: v for k, v in pred.items() if k != "all_factors"} if pred else {"status": "warming_up"}),
                "alerts": new_alerts}

    def _maybe_alert(self, pred: dict) -> list[dict]:
        level = pred["risk_level"]
        now = time.time()
        out = []
        escalated = RANK[level] > RANK[self._last_risk]
        if level != "low" and (escalated or now - self._last_alert > ALERT_COOLDOWN * 3):
            if escalated or now - self._last_alert > ALERT_COOLDOWN:
                top = pred["top_factors"][0]["text"] if pred["top_factors"] else "no dominant metric"
                msg = f"{level.upper()} failure risk: {pred['probability']*100:.0f}% within {pred['horizon_minutes']} min. {top}."
                out.append(self.repo.insert_alert("critical" if level == "high" else "warning", msg, self.mode))
                self._last_alert = now
        self._last_risk = level
        return out

    # ---- lifecycle --------------------------------------------------------
    async def broadcast(self, payload: dict) -> None:
        dead = []
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:  # noqa: BLE001
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    async def run(self) -> None:
        log.info("Monitor loop started (interval %.1fs)", self.s.collect_interval)
        n = 0
        while True:
            try:
                payload = await self.tick()
                await self.broadcast(payload)
                n += 1
                if n % 1800 == 0:
                    self.repo.prune()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("Monitor tick failed")
            await asyncio.sleep(1.0 if self.replay else self.s.collect_interval)

    def start(self) -> None:
        self._task = asyncio.create_task(self.run())

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
