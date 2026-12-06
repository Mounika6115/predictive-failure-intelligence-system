# predictive-failure-intelligence-system

## AI Future Failure Simulator

Monitors a server in real time, **predicts failures before they happen**, finds similar past incidents,
explains the risk in plain language and lets you ask "what if traffic doubles?".
Everything runs locally, free, with **no API keys**.

```
psutil + DB probe + HTTP probe ─▶ SQLite ─▶ 10-second bins ─▶ features (5 min window)
                                                                  │
                    ┌─────────────────── ML ENGINE ───────────────┴──────────────┐
                    │ 10-model bagged gradient boosting + isotonic calibration   │
                    │ Isolation Forest (abnormal behaviour)                      │
                    │ => probability, 80% interval, risk level, reasons, ETA     │
                    └───────────────┬────────────────────────────┬───────────────┘
                       fact sheet   │                            │ query
                                    ▼                            ▼
                         LLM explainer (Ollama)  ◀── sources ── RAG (embeddings + vector store)
                         + number guardrail + template fallback
                                    │
                  FastAPI REST + WebSocket ─▶ React dashboard (+ what-if simulator)
```

## The rule that makes this trustworthy
**Only the ML engine produces numbers.** The LLM gets a JSON "fact sheet" and may only explain it.
`app/llm/guardrails.py` scans every LLM answer; if it contains a number that is not in the fact sheet
(for example an invented "85% chance"), the answer is **rejected** and a deterministic template is shown instead.
With no LLM running at all, the app still works fully.

## Quick start

**Backend** (Python 3.10+)
```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```
Authentication remains enabled by default. On an empty database, you can register the first regular
user at `/register` or bootstrap an administrator from environment variables (recommended for the
production owner account). Set credentials in the environment before starting the backend; never
commit them:

```powershell
$env:PFIS_ADMIN_EMAIL = "admin@example.com"
$env:PFIS_ADMIN_PASSWORD = "choose-a-strong-password"   # at least 10 characters
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
```

The first start trains the model on synthetic data (about 30 s) and writes `reports/evaluation.json`.
After the account exists, the environment variables are no longer needed. Changing them later does **not**
reset an existing password — use the CLI. Or train explicitly: `python -m app.ml.train`.

**Frontend** (Node 18+), in a second terminal
```bash
cd frontend
npm install
npm run dev          # open http://localhost:5173
```

Open `http://localhost:5173/register` to create a regular user account, or sign in with the configured
administrator account. Public registration never grants administrator privileges.

## Authentication

- **Server-verified login.** Credentials are checked by FastAPI; the React app only stores the `user` object
  returned by `/api/auth/me` in memory. There is no client-side password check and no fake session.
- **Passwords** are stored as PBKDF2-HMAC-SHA256 hashes (600,000 iterations, per-user random salt). Plaintext
  passwords are never stored or logged.
- **Sessions** are opaque 256-bit tokens in an `HttpOnly`, `SameSite=Lax` cookie named `pfis_session`. The
  database stores only the SHA-256 digest of each token. Remember Me turns the cookie persistent (30 days);
  otherwise it is a browser-session cookie. Server expiry defaults to 12 hours.
- **Protected surface:** every `/api/*` route except `/health`, `/api/auth/login`, `/api/auth/register`,
  `/api/auth/logout` and `/api/auth/config`, plus the `/ws/live` WebSocket. Unauthenticated WebSocket
  attempts are closed with code `1008`.
- **Throttling:** 8 failed attempts per client/email in 5 minutes by default.

### User management (backend CLI)

```bash
python -m app.auth_cli create-user --email ops@example.com --name "Ops User" --role operator
python -m app.auth_cli list-users
python -m app.auth_cli reset-password --email admin@example.com
python -m app.auth_cli delete-user --email old@example.com
```

Passwords are prompted for (and confirmed) unless you deliberately pass `--password` for automation. Resetting
a password revokes that user's existing sessions. Public registration always assigns the `user` role. CLI-created
accounts may use `admin`, `operator` or `viewer`; roles are stored for future policy, and currently all authenticated
accounts have access to the same dashboard APIs.

### Authentication settings

| Variable | Default | Purpose |
|---|---|---|
| `PFIS_ADMIN_EMAIL` / `PFIS_ADMIN_PASSWORD` | unset | Bootstrap the first administrator on an empty database |
| `PFIS_ADMIN_NAME` | `Administrator` | Display name for the bootstrap account |
| `PFIS_AUTH_ENABLED` | `1` | Set `0` only for isolated API automation; this leaves the API open |
| `PFIS_SESSION_HOURS` | `12` | Server-side session lifetime |
| `PFIS_REMEMBER_DAYS` | `30` | Remember-Me lifetime |
| `PFIS_COOKIE_SECURE` | `0` | Set `1` when serving over HTTPS |
| `PFIS_MAX_LOGIN_FAILURES` | `8` | Failed attempts allowed per window |
| `PFIS_LOGIN_WINDOW_SECONDS` | `300` | Throttle window |

There is **no self-service password recovery**; a PFIS administrator resets passwords with the CLI. Do not expose
the backend directly to the internet without TLS and `PFIS_COOKIE_SECURE=1`.

## Deployment (single Render Web Service)

The repository-root `Dockerfile` builds the React production assets and runs them with the existing FastAPI
application in one container. Nginx serves the frontend on Render's injected `PORT` and proxies `/api/`,
`/health`, and `/ws/` to FastAPI on loopback. The browser continues to use same-origin relative API and WebSocket
URLs; authentication cookies remain `HttpOnly`, `SameSite=Lax`, and secure in production. `render.yaml` selects
the root Dockerfile and `/health` as the Render health check.

Create one Render Web Service from this repository and use the included Blueprint configuration, or configure
the root `Dockerfile` manually. Render supplies `PORT`; do not set it to a fixed value. The container defaults
`DATA_DIR` to `/var/data` and stores SQLite, the trained model, evaluation report, vector index, and logs there.
You may set `DATA_DIR` to another writable directory; individual `DB_PATH`, `MODEL_PATH`, `REPORT_PATH`,
`VECTOR_DIR`, and `LOG_DIR` environment variables can override their respective paths.

**Persistent storage:** Render Free Web Services do not support persistent disks, so data under `/var/data`
is ephemeral and can be lost when the service restarts, sleeps, or is redeployed. For durable SQLite users,
sessions, metrics, and model state, use a paid Render instance and attach a persistent disk mounted at
`/var/data`. Run a single instance when using SQLite; multiple instances do not share the database.

The service enables authentication and secure cookies by default. No credentials are committed. Set
`PFIS_ADMIN_EMAIL` and `PFIS_ADMIN_PASSWORD` as encrypted Render environment variables before first startup
to bootstrap an administrator (set both or neither); otherwise, the first account can register at `/register`.
The bootstrap password must meet the existing password requirements. `PFIS_ADMIN_NAME` is optional. The
included defaults also set `LLM_PROVIDER=none`; all other optional integrations retain their existing defaults.

Required deployment environment variables: none need to be manually configured for a basic deployment.
Render injects `PORT`; `DATA_DIR` and the secure-auth settings are configured in `render.yaml` and have
container defaults. Recommended optional secrets are `PFIS_ADMIN_EMAIL` and `PFIS_ADMIN_PASSWORD`.

Local combined-image build:

```powershell
docker build -t pfis .
docker run --rm -p 10000:10000 -e PORT=10000 -e DATA_DIR=/var/data pfis
```

The first startup may take roughly 30 seconds while the model is trained. Docker health checks allow 120 seconds
for this initialization, and Render uses `/health` before routing traffic.

## Deployment (separate Railway or Docker services)

The repository includes a backend image definition at `backend/Dockerfile` and a frontend image at
`frontend/Dockerfile`. The frontend image serves the Vite build with Nginx and proxies `/api`, `/ws` and `/health`
to the backend. This keeps the browser and API on one origin, so the existing HttpOnly `SameSite=Lax` session
cookie remains first-party; the backend image enables `PFIS_COOKIE_SECURE=1` and authentication by default.

For Railway, create two services from this repository:

1. **Backend service:** use the repository root as the build context and `backend/Dockerfile` as its Dockerfile.
   Keep it private (no public domain is needed). Set `PORT=8000`, `PFIS_AUTH_ENABLED=1`, `PFIS_COOKIE_SECURE=1`,
   `LLM_PROVIDER=none`, `DB_PATH=/data/metrics.db`, `MODEL_PATH=/data/models/failure_model.joblib`,
   `REPORT_PATH=/data/reports/evaluation.json`, `VECTOR_DIR=/data/vector`, and `LOG_DIR=/data/logs`.
   Add a persistent volume mounted at `/data`. Configure `PFIS_ADMIN_EMAIL` and `PFIS_ADMIN_PASSWORD` in the
   platform's encrypted service variables before first startup to bootstrap the owner account; use a strong,
   unique production password. Existing admin passwords are never overwritten by bootstrap.
2. **Frontend service:** use the repository root as the build context and `frontend/Dockerfile` as its Dockerfile.
   Set `PFIS_BACKEND_URL` to the backend's private URL, for example
   `http://pfis-backend.railway.internal:8000`, and assign the public domain to this frontend service.
   Do not put credentials, tokens or other secrets in `VITE_*` variables; the frontend talks to the same-origin
   Nginx proxy.

Allow the backend time for its first model training run (roughly 30 seconds) and use `/health` as its health check.
Keep the backend at one replica when using SQLite: the database is on the persistent volume, but SQLite is not a
multi-replica shared database. The local `backend/data/metrics.db` is intentionally excluded from Git and must not
be copied to a public or production image. No uploaded-file feature exists currently. If production traffic later
requires multiple backend replicas, plan a database migration to PostgreSQL rather than sharing SQLite; do not
point the deployment at the local development database.

Local Docker build commands (Docker Desktop or another Docker daemon must be running):

```powershell
docker build -f backend/Dockerfile -t pfis-backend .
docker build -f frontend/Dockerfile -t pfis-frontend .
```

**Try it** (the dashboard needs about 1 minute of history before the first prediction)
1. Click **Replay a failure**. A synthetic failure (for example a memory leak) is fed through the *real pipeline* in about 2.5 minutes. Watch risk climb from Low to High, the reasons, similar incidents, and the alert.
2. Or create real load on your own machine: `python scripts/stress.py cpu --seconds 90`, `python scripts/stress.py mem --mb 1500`, `python scripts/stress.py db --connections 60`.
3. Drag the sliders in **What-if simulation** and compare against the current state.

**Optional upgrades** (none required)
| Want | Do |
|---|---|
| Real LLM explanations | Install [Ollama](https://ollama.com), then `ollama pull llama3.2:3b` (needs about 4 GB RAM). Detected automatically. |
| Semantic embeddings | `pip install sentence-transformers` (uses all-MiniLM-L6-v2). Default is an offline hashing embedder. |
| ChromaDB | `pip install chromadb` and `VECTOR_STORE=chroma` |
| Real PostgreSQL connection count | `pip install "psycopg[binary]"` and `MONITORED_PG_DSN=postgresql://user:pw@host/db` |
| Measure YOUR service's latency | `PROBE_URL=https://your-service/health` (default probes this API itself) |

## Module guide (read in this order)
| Module | File(s) | What it does |
|---|---|---|
| Config/logging | `app/config.py`, `logging_config.py` | Env-based settings, console + rotating file logs |
| Collectors | `app/collectors/system.py` | psutil CPU/RAM/disk, HTTP latency probe, DB connections (Postgres query, or established TCP connections to DB ports) |
| Storage | `app/storage/db.py` | SQLite tables: metrics, predictions, alerts, users, sessions |
| Domain model | `app/ml/domain.py` | Constants and the documented latency/load model shared by generator and simulator |
| Synthetic data | `app/ml/synthetic.py` | 7 scenarios: normal, near-miss (hard negatives), memory leak, CPU saturation, DB exhaustion, disk fill, latency spiral. Label = "failure within 15 min" |
| Features | `app/ml/features.py` | Mean/std/max/slope/last per metric over a 5 min window + "minutes until any limit" |
| Model | `app/ml/ensemble.py`, `train.py`, `evaluate.py` | Bagged HistGradientBoosting, isotonic calibration, thresholds chosen from validation precision, full evaluation report |
| Predictor | `app/ml/predictor.py` | Probability + 80% interval + confidence + reasons (baseline substitution) + trend ETA + anomaly flag |
| RAG | `app/rag/*`, `data/incidents/*.md` | Markdown postmortems/runbooks -> chunks -> embeddings -> vector store -> top-k with source references |
| LLM | `app/llm/*` | Fact sheet, prompt, Ollama provider, guardrail, template fallback |
| Simulator | `app/simulation/simulator.py` | Builds a synthetic window from sliders and runs it through the same model |
| Monitor | `app/services/monitor.py` | The loop: collect, store, resample, predict, alert, broadcast. Also drives demo replay |
| API | `app/main.py` | REST + `WS /ws/live` |
| UI | `frontend/src` | React + Recharts dashboard |

**Add your own incidents:** drop `.md` files into `backend/data/incidents/` (copy the header format of an existing file, set `synthetic: false`). The index rebuilds on next start.

## API
`POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` · `GET /api/auth/config` ·
`GET /api/status` · `GET /api/metrics?seconds=300` · `GET /api/prediction/current` · `GET /api/incidents/similar` ·
`GET /api/incidents/search?q=...` · `GET /api/explanation` · `POST /api/simulate` · `GET /api/model/report` ·
`GET /api/alerts` · `POST /api/demo/start` · `POST /api/demo/stop` · `WS /ws/live` (interactive docs at `/docs`)

All routes except `/health` and the public auth endpoints require a valid `pfis_session` cookie; the WebSocket
is authenticated during the handshake as well.

## Tests
```bash
cd backend && python -m pytest -q      # 41 tests
```
Covers label correctness, no train/serve feature skew, guardrail rejection of invented numbers, retrieval relevance,
model-vs-baseline sanity, simulation monotonicity, the API including a full replay, and the authentication layer
(protected routes, hardened cookies, logout revocation, expiry, throttling, bootstrap and WebSocket rejection).

## Evaluation (synthetic held-out runs, split by whole run)
See `backend/reports/evaluation.json` after training. Metrics: PR-AUC, Brier score, reliability curve, precision/recall at the
High cut-off, **false alarms per hour**, **lead time before failure**, comparison with a static threshold and logistic regression,
and a **leave-one-failure-type-out** test.

## Honest limitations
* The model is trained on **synthetic** failures (clearly labelled everywhere). Real production accuracy is unproven until you retrain on real labelled incidents.
* It generalises poorly to failure types it never saw (see `unseen_scenario_pr_auc`). Add real incidents to fix that.
* The default hashing embedder is lexical; install sentence-transformers for true semantic search.
* The incident corpus is 10 short synthetic documents, written for the demo.
* Demo replay mode is a simulation. Live mode uses real metrics but your machine rarely fails on demand, hence replay and `stress.py`.
