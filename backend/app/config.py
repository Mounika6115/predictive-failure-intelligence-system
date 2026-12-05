"""Central configuration. Everything is overridable with environment variables,
so there are no secrets or paid keys in the code."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(int(default))).strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    # paths
    db_path: Path
    model_path: Path
    report_path: Path
    incidents_dir: Path
    vector_dir: Path
    log_dir: Path
    # monitoring
    monitor_enabled: bool
    collect_interval: float        # seconds between samples
    probe_url: str                 # URL whose response time we measure
    disk_path: str
    db_ports: tuple[int, ...]      # ports treated as "database" connections
    db_max_connections: int
    pg_dsn: str                    # optional real PostgreSQL DSN
    # ML
    auto_train: bool
    train_runs: int                # synthetic runs per scenario
    # RAG / LLM
    embedder: str                  # auto | hashing | minilm
    vector_store: str              # simple | chroma
    llm_provider: str              # ollama | none
    ollama_url: str
    ollama_model: str
    llm_timeout: float
    # misc
    log_level: str
    cors_origins: tuple[str, ...]
    # authentication (safe defaults; credentials come from the environment only)
    auth_enabled: bool = True
    auth_session_hours: float = 12.0
    auth_remember_days: float = 30.0
    auth_cookie_secure: bool = False
    auth_admin_email: str = ""
    auth_admin_password: str = ""
    auth_admin_name: str = "Administrator"
    auth_max_failures: int = 8
    auth_failure_window: float = 300.0

    @classmethod
    def from_env(cls) -> "Settings":
        g = os.getenv
        return cls(
            db_path=Path(g("DB_PATH", BASE_DIR / "data" / "metrics.db")),
            model_path=Path(g("MODEL_PATH", BASE_DIR / "models" / "failure_model.joblib")),
            report_path=Path(g("REPORT_PATH", BASE_DIR / "reports" / "evaluation.json")),
            incidents_dir=Path(g("INCIDENTS_DIR", BASE_DIR / "data" / "incidents")),
            vector_dir=Path(g("VECTOR_DIR", BASE_DIR / "data" / "vector")),
            log_dir=Path(g("LOG_DIR", BASE_DIR / "logs")),
            monitor_enabled=_bool("MONITOR_ENABLED", True),
            collect_interval=float(g("COLLECT_INTERVAL", "2")),
            probe_url=g("PROBE_URL", "http://127.0.0.1:8000/health"),
            disk_path=g("DISK_PATH", os.path.abspath(os.sep)),
            db_ports=tuple(int(p) for p in g("DB_PORTS", "5432,3306,27017,55432").split(",")),
            db_max_connections=int(g("DB_MAX_CONNECTIONS", "100")),
            pg_dsn=g("MONITORED_PG_DSN", ""),
            auto_train=_bool("AUTO_TRAIN", True),
            train_runs=int(g("TRAIN_RUNS", "40")),
            embedder=g("EMBEDDER", "auto"),
            vector_store=g("VECTOR_STORE", "simple"),
            llm_provider=g("LLM_PROVIDER", "ollama"),
            ollama_url=g("OLLAMA_URL", "http://127.0.0.1:11434"),
            ollama_model=g("OLLAMA_MODEL", "llama3.2:3b"),
            llm_timeout=float(g("LLM_TIMEOUT", "25")),
            log_level=g("LOG_LEVEL", "INFO"),
            cors_origins=tuple(g("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")),
            auth_enabled=_bool("PFIS_AUTH_ENABLED", True),
            auth_session_hours=float(g("PFIS_SESSION_HOURS", "12")),
            auth_remember_days=float(g("PFIS_REMEMBER_DAYS", "30")),
            auth_cookie_secure=_bool("PFIS_COOKIE_SECURE", False),
            auth_admin_email=g("PFIS_ADMIN_EMAIL", "").strip(),
            auth_admin_password=g("PFIS_ADMIN_PASSWORD", ""),
            auth_admin_name=g("PFIS_ADMIN_NAME", "Administrator").strip() or "Administrator",
            auth_max_failures=int(g("PFIS_MAX_LOGIN_FAILURES", "8")),
            auth_failure_window=float(g("PFIS_LOGIN_WINDOW_SECONDS", "300")),
        )
