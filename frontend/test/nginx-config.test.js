import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const template = readFileSync(new URL("../nginx.conf.template", import.meta.url), "utf8");
const entrypoint = readFileSync(new URL("../docker-entrypoint.sh", import.meta.url), "utf8");

test("upstream HTTPS uses the configured backend hostname for verified TLS", () => {
  assert.match(template, /^\s*proxy_ssl_server_name on;$/m);
  assert.match(template, /^\s*proxy_ssl_name \$proxy_host;$/m);
  assert.match(template, /^\s*proxy_ssl_verify on;$/m);
  assert.match(
    template,
    /^\s*proxy_ssl_trusted_certificate \/etc\/ssl\/certs\/ca-certificates\.crt;$/m,
  );
  assert.doesNotMatch(template, /proxy_ssl_verify\s+off;/i);
});

test("API, health, and WebSocket routes keep using the configurable backend", () => {
  assert.equal((template.match(/proxy_pass \$\{PFIS_BACKEND_URL\};/g) ?? []).length, 3);
  assert.match(template, /location \/api\/\s*\{/);
  assert.match(template, /location = \/health\s*\{/);
  assert.match(template, /location \/ws\/\s*\{[\s\S]*?proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(template, /proxy_set_header Connection \$connection_upgrade;/);
});

test("entrypoint substitutes only Render variables and preserves Nginx variables", () => {
  assert.match(entrypoint, /envsubst '\$\{PORT\} \$\{PFIS_BACKEND_URL\}'/);
});
