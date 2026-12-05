"""FastAPI application: wires every module together."""
from __future__ import annotations

import asyncio
import logging
import platform
import sys
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.schemas import LoginRequest, RegistrationRequest, ReplayRequest, SimulationRequest
from app.auth import (
    COOKIE_NAME,
    MIN_PASSWORD_LENGTH,
    LoginRateLimiter,
    hash_password,
    is_valid_email,
    new_session_token,
    normalize_email,
    token_digest,
    validate_password_strength,
    verify_password,
)
from app.config import Settings
from app.llm.explainer import Explainer
from app.llm.provider import get_provider
from app.logging_config import setup_logging
from app.ml import train as trainer
from app.ml.domain import HORIZON_MINUTES
from app.ml.predictor import Predictor
from app.rag.retriever import IncidentRetriever
from app.services.monitor import MonitorService
from app.simulation.simulator import Scenario, simulate
from app.storage.db import Repository, public_user

log = logging.getLogger(__name__)

PUBLIC_API_PATHS = {"/api/auth/login", "/api/auth/register", "/api/auth/logout", "/api/auth/config"}


def _bootstrap_admin(settings: Settings, repo: Repository) -> None:
    """Create the first administrator from env vars, never from code constants."""
    if not settings.auth_enabled:
        log.warning("Authentication is disabled (PFIS_AUTH_ENABLED=0); API access is open.")
        return

    email = normalize_email(settings.auth_admin_email)
    password = settings.auth_admin_password
    if email or password:
        if not is_valid_email(email):
            raise RuntimeError("PFIS_ADMIN_EMAIL must be a valid email address.")
        if not password:
            raise RuntimeError("PFIS_ADMIN_PASSWORD is required when PFIS_ADMIN_EMAIL is set.")
        if repo.get_user_by_email(email) is None:
            try:
                validate_password_strength(password)
            except ValueError as exc:
                raise RuntimeError(f"PFIS_ADMIN_PASSWORD is invalid: {exc}") from exc
            repo.create_user(email, settings.auth_admin_name, hash_password(password), "admin")
            log.info("Created bootstrap administrator %s", email)
        else:
            log.info("Bootstrap administrator %s already exists; password left unchanged.", email)

    if repo.count_users() == 0:
        log.info(
            "No users exist. Authentication remains enabled; public registration "
            "will create a user-role account. Administrators can be provisioned "
            "with PFIS_ADMIN_EMAIL/PFIS_ADMIN_PASSWORD or the account CLI."
        )


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        setup_logging(settings.log_level, settings.log_dir)
        if not settings.model_path.exists():
            if not settings.auto_train:
                raise RuntimeError(f"No model at {settings.model_path}. Run: python -m app.ml.train")
            log.warning("No trained model found: training one now on synthetic data (about 30 s)...")
            trainer.save(await asyncio.to_thread(trainer.train_and_evaluate, settings), settings)
        app.state.settings = settings
        app.state.started_at = time.time()
        app.state.predictor = Predictor.load(settings.model_path)
        app.state.repo = Repository(settings.db_path)
        _bootstrap_admin(settings, app.state.repo)
        app.state.retriever = IncidentRetriever(settings)
        await asyncio.to_thread(app.state.retriever.build)
        app.state.explainer = Explainer(get_provider(settings))
        app.state.monitor = MonitorService(settings, app.state.repo, app.state.predictor)
        if settings.monitor_enabled:
            app.state.monitor.start()
        log.info("Ready. LLM provider: %s", settings.llm_provider)
        yield
        await app.state.monitor.stop()

    app = FastAPI(title="AI Future Failure Simulator", version="1.0", lifespan=lifespan)
    app.state.login_limiter = LoginRateLimiter(settings.auth_max_failures, settings.auth_failure_window)

    @app.middleware("http")
    async def require_authentication(request: Request, call_next):
        if not settings.auth_enabled:
            return await call_next(request)
        path = request.url.path
        if not path.startswith("/api/") or path in PUBLIC_API_PATHS:
            return await call_next(request)
        token = request.cookies.get(COOKIE_NAME)
        user = app.state.repo.get_session_user(token_digest(token)) if token else None
        if user is None:
            response = JSONResponse({"detail": "Authentication required"}, status_code=401)
            if token:
                response.delete_cookie(COOKIE_NAME, path="/")
            return response
        request.state.user = user
        return await call_next(request)

    # Added after the auth middleware so CORS headers are present even on 401 responses.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health")
    def health():
        return {"status": "ok"}

    @app.get("/api/auth/config")
    def auth_config():
        return {
            "auth_enabled": settings.auth_enabled,
            "password_reset": False,
            "min_password_length": MIN_PASSWORD_LENGTH,
        }

    @app.post("/api/auth/register", status_code=201)
    def register(body: RegistrationRequest):
        if not settings.auth_enabled:
            raise HTTPException(503, "Authentication is disabled on this server.")

        full_name = " ".join(body.full_name.split())
        if len(full_name) < 2:
            raise HTTPException(400, "Enter your full name.")

        email = normalize_email(body.email)
        if not is_valid_email(email):
            raise HTTPException(400, "Enter a valid email address.")

        if body.password != body.confirm_password:
            raise HTTPException(400, "Passwords do not match.")

        try:
            validate_password_strength(body.password)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc

        repo = app.state.repo
        if repo.get_user_by_email(email) is not None:
            raise HTTPException(409, "A user with this email already exists.")
        try:
            user = repo.create_user(
                email,
                full_name,
                hash_password(body.password),
                "user",
            )
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc

        return {"user": user, "message": "Account created successfully."}

    @app.post("/api/auth/login")
    def login(body: LoginRequest, request: Request, response: Response):
        if not settings.auth_enabled:
            raise HTTPException(503, "Authentication is disabled on this server.")
        email = normalize_email(body.email)
        if not is_valid_email(email):
            raise HTTPException(400, "Enter a valid email address.")

        client_ip = request.client.host if request.client else "unknown"
        throttle_key = f"{client_ip}|{email}"
        retry_after = app.state.login_limiter.retry_after(throttle_key)
        if retry_after > 0:
            raise HTTPException(
                429,
                "Too many failed sign-in attempts. Try again later.",
                headers={"Retry-After": str(int(retry_after) + 1)},
            )

        user = app.state.repo.get_user_by_email(email)
        if user is None:
            # Burn comparable CPU time so unknown emails cannot be timed reliably.
            hash_password(body.password)
            valid = False
        else:
            valid = verify_password(body.password, user["password_hash"]) and not user["disabled"]

        if not valid:
            app.state.login_limiter.record_failure(throttle_key)
            raise HTTPException(401, "Invalid email or password.")

        app.state.login_limiter.clear(throttle_key)
        token = new_session_token()
        remember = bool(body.remember_me)
        ttl_seconds = settings.auth_remember_days * 86400 if remember else settings.auth_session_hours * 3600
        app.state.repo.create_session(
            token_digest(token),
            user["id"],
            time.time() + ttl_seconds,
            request.headers.get("user-agent", ""),
            client_ip,
        )
        app.state.repo.prune_sessions()
        response.set_cookie(
            key=COOKIE_NAME,
            value=token,
            max_age=int(ttl_seconds) if remember else None,
            path="/",
            httponly=True,
            samesite="lax",
            secure=settings.auth_cookie_secure,
        )
        return {"user": public_user(user)}

    @app.post("/api/auth/logout")
    def logout(request: Request):
        token = request.cookies.get(COOKIE_NAME)
        if token:
            app.state.repo.delete_session(token_digest(token))
        response = JSONResponse({"ok": True})
        response.delete_cookie(COOKIE_NAME, path="/")
        return response

    @app.get("/api/auth/me")
    def me(request: Request):
        if not settings.auth_enabled:
            raise HTTPException(503, "Authentication is disabled on this server.")
        return {"user": request.state.user}

    @app.get("/api/status")
    def status():
        m = app.state.monitor
        prov = app.state.explainer.provider
        return {"mode": m.mode, "monitor_enabled": settings.monitor_enabled,
                "llm": {"provider": settings.llm_provider, "available": bool(prov and prov.available()),
                        "model": settings.ollama_model},
                "embedder": app.state.retriever.embedder.name, "documents": app.state.retriever.n_docs,
                "replay": m.replay and {"scenario": m.replay["scenario"]}}

    @app.get("/api/metrics")
    def metrics(seconds: int = Query(300, ge=10, le=86400)):
        m = app.state.monitor
        if m.mode == "replay":
            return {"mode": "replay", "rows": [r for r in list(m.replay_raw)[-(seconds // 10):]]}
        return {"mode": "live", "rows": app.state.repo.recent_metrics(seconds, "live")}

    @app.get("/api/prediction/current")
    def prediction():
        p = app.state.monitor.latest
        if not p:
            return {"status": "warming_up"}
        return {k: v for k, v in p.items()} | {"mode": app.state.monitor.mode}

    @app.get("/api/incidents/similar")
    def similar(k: int = Query(3, ge=1, le=10)):
        p = app.state.monitor.latest
        if not p or not p["top_factors"]:
            return {"query": "", "results": []}
        q = app.state.retriever.query_from_prediction(p)
        return {"query": q, "results": app.state.retriever.search(q, k)}

    @app.get("/api/incidents/search")
    def search(q: str = Query(..., min_length=2), k: int = Query(3, ge=1, le=10)):
        return {"query": q, "results": app.state.retriever.search(q, k)}

    @app.get("/api/incidents")
    def incident_library():
        return {"documents": app.state.retriever.list_documents()}

    @app.get("/api/incidents/{doc_id}")
    def incident_detail(doc_id: str):
        doc = app.state.retriever.get_document(doc_id)
        if not doc:
            raise HTTPException(404, f"Unknown incident: {doc_id}")
        return doc

    @app.get("/api/explanation")
    async def explanation():
        p = app.state.monitor.latest
        if not p:
            return {"status": "warming_up"}
        hits = app.state.retriever.search(app.state.retriever.query_from_prediction(p), 3) if p["top_factors"] else []
        res = await asyncio.to_thread(app.state.explainer.explain, p, hits)
        return {**res, "incidents": hits}

    @app.post("/api/simulate")
    def simulate_endpoint(req: SimulationRequest):
        m = app.state.monitor
        cur = m.latest_row
        sc = Scenario(req.cpu_pct, req.mem_pct, req.db_connections, req.traffic_multiplier,
                      req.disk_pct if req.disk_pct is not None else (cur["disk"] if cur else 50.0), req.trend)
        return simulate(app.state.predictor, cur, sc, settings.db_max_connections)

    @app.get("/api/model/report")
    def report():
        return app.state.predictor.report

    @app.get("/api/alerts")
    def alerts(limit: int = Query(30, ge=1, le=200)):
        return {"alerts": app.state.repo.recent_alerts(limit)}

    @app.get("/api/predictions")
    def prediction_history(seconds: int = Query(3600, ge=60, le=86400)):
        return {"rows": app.state.repo.recent_predictions(seconds)}

    @app.get("/api/system/info")
    def system_info():
        m, prov = app.state.monitor, app.state.explainer.provider
        return {
            "application": {
                "name": "Predictive Failure Intelligence System", "short_name": "PFIS", "version": "1.0",
                "environment": "local", "python": platform.python_version(),
                "platform": f"{platform.system()} {platform.release()}",
                "uptime_seconds": int(time.time() - app.state.started_at),
            },
            "monitoring": {
                "enabled": settings.monitor_enabled, "mode": m.mode,
                "collect_interval_seconds": settings.collect_interval,
                "probe_url": settings.probe_url, "disk_path": settings.disk_path,
                "db_ports": list(settings.db_ports), "db_max_connections": settings.db_max_connections,
                "db_engine": "SQLite",
            },
            "ml": {
                "model_file": settings.model_path.name, "horizon_minutes": HORIZON_MINUTES,
                "thresholds": app.state.predictor.thresholds, "trained_on": "synthetic data",
                "report_available": settings.report_path.exists(),
            },
            "rag": {
                "embedder": app.state.retriever.embedder.name,
                "documents": app.state.retriever.n_docs,
                "vector_store": settings.vector_store,
            },
            "llm": {
                "provider": settings.llm_provider, "available": bool(prov and prov.available()),
                "model": settings.ollama_model, "timeout_seconds": settings.llm_timeout,
            },
        }

    @app.post("/api/demo/start")
    def demo_start(req: ReplayRequest):
        try:
            return app.state.monitor.start_replay(req.scenario, req.seed)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc

    @app.post("/api/demo/stop")
    def demo_stop():
        app.state.monitor.stop_replay()
        return {"mode": "live"}

    @app.websocket("/ws/live")
    async def ws_live(ws: WebSocket):
        if settings.auth_enabled:
            token = ws.cookies.get(COOKIE_NAME)
            user = app.state.repo.get_session_user(token_digest(token)) if token else None
            if user is None:
                await ws.accept()
                await ws.close(code=1008, reason="Authentication required")
                return
        await ws.accept()
        app.state.monitor.clients.add(ws)
        try:
            while True:
                await ws.receive_text()     # keep the connection open; we only push
        except WebSocketDisconnect:
            pass
        finally:
            app.state.monitor.clients.discard(ws)

    return app


app = create_app()
