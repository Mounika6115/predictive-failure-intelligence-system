"""Tiny SQLite repository (stdlib only). Swap for Postgres later if needed."""
from __future__ import annotations

import logging
import sqlite3
import threading
import time
from pathlib import Path

log = logging.getLogger(__name__)

SCHEMA = """
CREATE TABLE IF NOT EXISTS metrics(
  ts REAL, cpu REAL, mem REAL, disk REAL, latency_ms REAL,
  db_connections REAL, db_pct REAL, latency_estimated INTEGER, source TEXT);
CREATE INDEX IF NOT EXISTS idx_metrics_ts ON metrics(ts);
CREATE TABLE IF NOT EXISTS predictions(ts REAL, probability REAL, risk TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS alerts(ts REAL, level TEXT, message TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  password_hash TEXT NOT NULL,
  created_at REAL NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at REAL NOT NULL,
  expires_at REAL NOT NULL,
  last_seen REAL NOT NULL,
  user_agent TEXT,
  ip TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
"""
METRIC_COLS = ("ts", "cpu", "mem", "disk", "latency_ms", "db_connections", "db_pct", "latency_estimated", "source")
PUBLIC_USER_FIELDS = ("id", "email", "display_name", "role", "created_at")
SESSION_USER_FIELDS = ("id", "email", "display_name", "role")


def public_user(row: dict) -> dict:
    """Strip secrets (password hash) before a user object leaves the backend."""
    return {key: row[key] for key in PUBLIC_USER_FIELDS if key in row}


class Repository:
    def __init__(self, path: Path | str):
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._lock = threading.Lock()
        with self._lock:
            self._conn.executescript(SCHEMA)

    def _exec(self, sql: str, params: tuple = ()):
        with self._lock:
            cur = self._conn.execute(sql, params)
            self._conn.commit()
            return cur

    def _query(self, sql: str, params: tuple = ()) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._conn.execute(sql, params).fetchall()]

    def insert_metric(self, row: dict, source: str = "live") -> None:
        vals = [row.get(c) for c in METRIC_COLS[:-2]] + [int(row.get("latency_estimated", 0)), source]
        self._exec(f"INSERT INTO metrics VALUES ({','.join('?' * len(METRIC_COLS))})", tuple(vals))

    def recent_metrics(self, seconds: float, source: str = "live") -> list[dict]:
        return self._query(
            "SELECT * FROM metrics WHERE ts >= ? AND source = ? ORDER BY ts",
            (time.time() - seconds, source),
        )

    def insert_prediction(self, ts: float, prob: float, risk: str, source: str) -> None:
        self._exec("INSERT INTO predictions VALUES (?,?,?,?)", (ts, prob, risk, source))

    def recent_predictions(self, seconds: float, limit: int = 2000) -> list[dict]:
        return self._query(
            "SELECT * FROM predictions WHERE ts >= ? ORDER BY ts DESC LIMIT ?",
            (time.time() - seconds, limit),
        )[::-1]

    def insert_alert(self, level: str, message: str, source: str, ts: float | None = None) -> dict:
        ts = ts or time.time()
        self._exec("INSERT INTO alerts VALUES (?,?,?,?)", (ts, level, message, source))
        return {"ts": ts, "level": level, "message": message, "source": source}

    def recent_alerts(self, limit: int = 50) -> list[dict]:
        return self._query("SELECT * FROM alerts ORDER BY ts DESC LIMIT ?", (limit,))

    def prune(self, keep_seconds: float = 86400) -> None:
        self._exec("DELETE FROM metrics WHERE ts < ?", (time.time() - keep_seconds,))
        self._exec("DELETE FROM predictions WHERE ts < ?", (time.time() - keep_seconds,))

    # ---- users and sessions ------------------------------------------------
    def create_user(
        self,
        email: str,
        display_name: str,
        password_hash: str,
        role: str = "admin",
    ) -> dict:
        now = time.time()
        try:
            cur = self._exec(
                "INSERT INTO users(email, display_name, role, password_hash, created_at) VALUES (?,?,?,?,?)",
                (email, display_name, role, password_hash, now),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError(f"A user with email {email} already exists") from exc
        return public_user(self._query("SELECT * FROM users WHERE id = ?", (cur.lastrowid,))[0])

    def get_user_by_email(self, email: str) -> dict | None:
        rows = self._query("SELECT * FROM users WHERE email = ?", (email,))
        return rows[0] if rows else None

    def get_user_by_id(self, user_id: int) -> dict | None:
        rows = self._query("SELECT * FROM users WHERE id = ?", (user_id,))
        return rows[0] if rows else None

    def list_users(self) -> list[dict]:
        rows = self._query("SELECT * FROM users ORDER BY email")
        return [public_user(row) | {"disabled": bool(row["disabled"])} for row in rows]

    def count_users(self) -> int:
        return int(self._query("SELECT COUNT(*) AS n FROM users")[0]["n"])

    def update_user_password(self, user_id: int, password_hash: str) -> bool:
        cur = self._exec("UPDATE users SET password_hash = ? WHERE id = ?", (password_hash, user_id))
        return cur.rowcount > 0

    def set_user_disabled(self, user_id: int, disabled: bool) -> bool:
        cur = self._exec("UPDATE users SET disabled = ? WHERE id = ?", (int(disabled), user_id))
        if disabled:
            self.delete_user_sessions(user_id)
        return cur.rowcount > 0

    def delete_user(self, user_id: int) -> bool:
        cur = self._exec("DELETE FROM users WHERE id = ?", (user_id,))
        return cur.rowcount > 0

    def create_session(
        self,
        token_hash: str,
        user_id: int,
        expires_at: float,
        user_agent: str = "",
        ip: str = "",
    ) -> None:
        now = time.time()
        self._exec(
            "INSERT INTO sessions(token_hash, user_id, created_at, expires_at, last_seen, user_agent, ip) "
            "VALUES (?,?,?,?,?,?,?)",
            (token_hash, user_id, now, expires_at, now, user_agent[:300], ip[:100]),
        )

    def get_session_user(self, token_hash: str) -> dict | None:
        rows = self._query(
            "SELECT s.expires_at, u.id, u.email, u.display_name, u.role, u.disabled "
            "FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?",
            (token_hash,),
        )
        if not rows:
            return None
        row = rows[0]
        if row["expires_at"] <= time.time() or row["disabled"]:
            self.delete_session(token_hash)
            return None
        self._exec("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", (time.time(), token_hash))
        return {key: row[key] for key in SESSION_USER_FIELDS}

    def delete_session(self, token_hash: str) -> None:
        self._exec("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))

    def delete_user_sessions(self, user_id: int) -> None:
        self._exec("DELETE FROM sessions WHERE user_id = ?", (user_id,))

    def prune_sessions(self) -> None:
        self._exec("DELETE FROM sessions WHERE expires_at <= ?", (time.time(),))
