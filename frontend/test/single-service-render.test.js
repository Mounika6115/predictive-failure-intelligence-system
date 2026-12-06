import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const nginx = read("../../deployment/nginx.conf.template");
const entrypoint = read("../../deployment/entrypoint.sh");
const render = read("../../render.yaml");
const dockerfile = read("../../Dockerfile");
const supervisor = read("../../deployment/supervisord.conf");
const api = read("../src/api.js");
const authContext = read("../src/context/AuthContext.jsx");
const liveContext = read("../src/context/LiveContext.jsx");

test("Render Nginx routes API, health, and WebSockets to the internal FastAPI", () => {
  assert.equal((nginx.match(/proxy_pass http:\/\/127\.0\.0\.1:8000;/g) ?? []).length, 3);
  assert.match(nginx, /location \/api\/\s*\{/);
  assert.match(nginx, /location = \/health\s*\{/);
  assert.match(nginx, /location \/ws\/\s*\{/);
  assert.match(nginx, /listen \$\{PORT\};/);
  assert.match(nginx, /proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(nginx, /proxy_set_header Connection \$connection_upgrade;/);
  assert.match(supervisor, /uvicorn app\.main:app --host 127\.0\.0\.1 --port 8000/);
});

test("proxy preserves browser auth cookies and frontend requests remain same-origin", () => {
  assert.match(nginx, /proxy_set_header Cookie \$http_cookie;/);
  assert.match(nginx, /proxy_pass_header Set-Cookie;/);
  assert.match(api, /fetch\(url, \{ credentials: "include", \.\.\.options \}\)/);
  assert.match(authContext, /getJSON\("\/api\/auth\/me"\)/);
  assert.doesNotMatch(api, /PFIS_BACKEND_URL|VITE_API_URL/);
  assert.match(liveContext, /location\.host\}\/ws\/live/);
});

test("entrypoint maps the data directory and substitutes only Render's port", () => {
  assert.match(entrypoint, /DB_PATH="\$\{DB_PATH:-\$\{DATA_DIR\}\/metrics\.db\}"/);
  assert.match(entrypoint, /MODEL_PATH="\$\{MODEL_PATH:-\$\{DATA_DIR\}\/models\/failure_model\.joblib\}"/);
  assert.match(entrypoint, /envsubst '\$\{PORT\}'/);
  assert.match(render, /healthCheckPath: \/health/);
  assert.match(render, /dockerfilePath: \.\/Dockerfile/);
  assert.match(render, /key: DATA_DIR\s+value: \/var\/data/);
  assert.doesNotMatch(render, /PFIS_BACKEND_URL/);
  assert.match(dockerfile, /HEALTHCHECK .*start-period=120s/);
});
