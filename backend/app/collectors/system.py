"""Real metric collection: psutil (CPU/RAM/disk), HTTP latency probe, DB connection probe."""
from __future__ import annotations

import logging
import socket
import time
import urllib.request

import psutil

from app.config import Settings
from app.ml.domain import latency_model

log = logging.getLogger(__name__)


def _clamp(v: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, v))


class SystemCollector:
    def __init__(self, settings: Settings):
        self.s = settings
        self._last_latency: float | None = None
        self._warned: set[str] = set()
        psutil.cpu_percent(interval=None)  # first call is meaningless; prime it

    def _warn_once(self, key: str, msg: str, *args) -> None:
        if key not in self._warned:
            self._warned.add(key)
            log.warning(msg, *args)

    # --- individual probes -------------------------------------------------
    def probe_latency_ms(self) -> float | None:
        """Wall-clock time of one HTTP GET against PROBE_URL (point it at the service you monitor)."""
        try:
            t0 = time.perf_counter()
            with urllib.request.urlopen(self.s.probe_url, timeout=3) as resp:
                resp.read(64)
            ms = (time.perf_counter() - t0) * 1000.0
            self._last_latency = ms
            return ms
        except (OSError, ValueError) as exc:
            self._warn_once("probe", "HTTP probe failed (%s); reusing last known latency", exc)
            return None

    def db_connections(self) -> int:
        """Real Postgres count if MONITORED_PG_DSN is set, else established TCP connections to DB ports."""
        if self.s.pg_dsn:
            try:
                import psycopg  # optional dependency

                with psycopg.connect(self.s.pg_dsn, connect_timeout=3) as conn:
                    return int(conn.execute("SELECT count(*) FROM pg_stat_activity").fetchone()[0])
            except Exception as exc:  # noqa: BLE001 - any driver error must not kill monitoring
                self._warn_once("pg", "PostgreSQL probe failed (%s); falling back to port counting", exc)
        try:
            conns = psutil.net_connections(kind="tcp")
        except (psutil.AccessDenied, PermissionError):
            self._warn_once("netperm", "No permission to list connections (macOS needs sudo); db connections = 0")
            return 0
        ports = set(self.s.db_ports)
        return sum(1 for c in conns if c.status == psutil.CONN_ESTABLISHED and c.raddr and c.raddr.port in ports)

    # --- one full sample ---------------------------------------------------
    def collect(self) -> dict:
        cpu = _clamp(psutil.cpu_percent(interval=None))
        mem = _clamp(psutil.virtual_memory().percent)
        try:
            disk = _clamp(psutil.disk_usage(self.s.disk_path).percent)
        except OSError as exc:
            self._warn_once("disk", "disk_usage failed: %s", exc)
            disk = 0.0
        conns = self.db_connections()
        db_pct = _clamp(conns / max(self.s.db_max_connections, 1) * 100.0)
        latency = self.probe_latency_ms()
        estimated = 0
        if latency is None:
            latency = self._last_latency
        if latency is None:  # never measured -> flagged model estimate, not a real measurement
            latency = float(latency_model(cpu, mem, db_pct))
            estimated = 1
        return {
            "ts": time.time(), "cpu": cpu, "mem": mem, "disk": disk, "latency_ms": latency,
            "db_connections": float(conns), "db_pct": db_pct, "latency_estimated": estimated,
            "host": socket.gethostname(),
        }
