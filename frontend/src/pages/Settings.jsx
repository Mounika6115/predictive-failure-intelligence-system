import React from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  DefinitionRow,
  ErrorState,
  PageHeader,
  SectionHeader,
  Skeleton,
  Toggle,
} from "../components/ui/Primitives.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useEndpoint } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { usePreferences } from "../hooks/usePreferences.js";
import { fmtPct, fmtProbability, fmtUptime } from "../lib/format.js";

const REFRESH_OPTIONS = [
  { value: 5, label: "Every 5 seconds" },
  { value: 10, label: "Every 10 seconds" },
  { value: 15, label: "Every 15 seconds" },
  { value: 30, label: "Every 30 seconds" },
  { value: 60, label: "Every 60 seconds" },
];

const RANGE_OPTIONS = [
  { value: 300, label: "Last 5 minutes" },
  { value: 900, label: "Last 15 minutes" },
  { value: 3600, label: "Last 1 hour" },
];

export default function Settings() {
  const { prefs, update, reset } = usePreferences();
  const { status, connected, mode } = useLive();
  const { data: system, error, refresh } = useEndpoint("/api/system/info", { interval: 30000 });
  const { data: report } = useEndpoint("/api/model/report", { interval: 60000 });
  const model = report?.model;
  const thresholds = system?.ml?.thresholds || status?.thresholds;

  return (
    <>
      <PageHeader
        eyebrow="Platform administration"
        title="System Settings"
        description="Inspect server-side monitoring, LLM and model configuration. Browser preferences are stored locally; secrets are never sent to the frontend."
        actions={
          <>
            <Badge tone="ok" icon="shield">No secrets exposed</Badge>
            <Badge tone="neutral" icon="server">{system?.application?.environment || "local"}</Badge>
            <button className="btn btn-secondary btn-sm" type="button" onClick={refresh}>
              <Icon name="refresh" size={14} /> Refresh server info
            </button>
          </>
        }
      />

      {error ? <ErrorState title="System information unavailable" message={error} onRetry={refresh} /> : null}

      <div className="settings-grid">
        <Card className="span-6">
          <SectionHeader title="Monitoring configuration" subtitle="Read-only settings from the running backend" icon="activity" />
          {system ? (
            <div className="settings-list">
              <DefinitionRow label="Monitor enabled" tone={system.monitoring.enabled ? "ok" : "danger"}>
                {system.monitoring.enabled ? "Yes" : "No"}
              </DefinitionRow>
              <DefinitionRow label="Collection interval">{system.monitoring.collect_interval_seconds} seconds</DefinitionRow>
              <DefinitionRow label="Latency probe">{system.monitoring.probe_url}</DefinitionRow>
              <DefinitionRow label="Disk path">{system.monitoring.disk_path}</DefinitionRow>
              <DefinitionRow label="DB ports">{system.monitoring.db_ports.join(", ")}</DefinitionRow>
              <DefinitionRow label="Max DB connections">{system.monitoring.db_max_connections}</DefinitionRow>
              <DefinitionRow label="Metric repository">{system.monitoring.db_engine}</DefinitionRow>
              <DefinitionRow label="Current mode" tone={system.monitoring.mode === "replay" ? "warn" : "ok"}>
                {system.monitoring.mode}
              </DefinitionRow>
              <DefinitionRow label="WebSocket" tone={connected ? "ok" : "danger"}>
                {connected ? "Connected" : "Reconnecting"}
              </DefinitionRow>
            </div>
          ) : (
            <div className="stack-skeleton">
              <Skeleton height={30} />
              <Skeleton height={30} />
              <Skeleton height={30} />
              <Skeleton height={30} />
            </div>
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> Change these values with backend environment variables and restart the API. They are not editable from the browser.
          </div>
        </Card>

        <Card className="span-6">
          <SectionHeader title="LLM configuration" subtitle="Explanation provider and guardrails" icon="sparkles" />
          {system ? (
            <div className="settings-list">
              <DefinitionRow label="Provider">{system.llm.provider}</DefinitionRow>
              <DefinitionRow label="Availability" tone={system.llm.available ? "ok" : "warn"}>
                {system.llm.available ? "Reachable" : "Unavailable · template fallback"}
              </DefinitionRow>
              <DefinitionRow label="Model">{system.llm.model}</DefinitionRow>
              <DefinitionRow label="Timeout">{system.llm.timeout_seconds} seconds</DefinitionRow>
              <DefinitionRow label="Number guardrail" tone="ok">
                Active on every LLM response
              </DefinitionRow>
              <DefinitionRow label="Secret handling">Server-side only</DefinitionRow>
            </div>
          ) : (
            <div className="stack-skeleton">
              <Skeleton height={30} />
              <Skeleton height={30} />
              <Skeleton height={30} />
            </div>
          )}
          <div className="secret-note">
            <Icon name="lock" size={16} />
            <span>
              API keys and credentials are never returned by the API. This application is designed to run locally without paid keys; when enabled, the
              local Ollama endpoint is used only by the backend.
            </span>
          </div>
        </Card>

        <Card className="span-6">
          <SectionHeader title="Refresh settings" subtitle="Applied immediately in this browser" icon="refresh" />
          <div className="preference-row">
            <div>
              <strong>Status / alert polling</strong>
              <small>WebSocket telemetry is pushed continuously; this controls background status and alert history polling.</small>
            </div>
            <select
              className="pref-select"
              value={prefs.statusRefreshSeconds}
              onChange={(event) => update({ statusRefreshSeconds: Number(event.target.value) })}
              aria-label="Status polling interval"
            >
              {REFRESH_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="preference-row">
            <div>
              <strong>Default monitoring window</strong>
              <small>Used as the initial range when opening Live Monitoring.</small>
            </div>
            <select
              className="pref-select"
              value={prefs.defaultRange}
              onChange={(event) => update({ defaultRange: Number(event.target.value) })}
              aria-label="Default monitoring time window"
            >
              {RANGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div className="card-note">
            <Icon name="info" size={14} /> Browser preferences are stored in localStorage under <code>pfis.preferences.v1</code>. Nothing is sent to the
            server.
          </div>
        </Card>

        <Card className="span-6">
          <SectionHeader title="Application preferences" subtitle="Local workspace behaviour" icon="settings" />
          <div className="toggle-stack">
            <Toggle
              label="Compact density"
              description="Tighter spacing for smaller screens and denser demos."
              checked={prefs.compact}
              onChange={(value) => update({ compact: value })}
            />
            <Toggle
              label="Notification indicator"
              description="Show the unread alert count in the top navigation and sidebar."
              checked={prefs.notifications}
              onChange={(value) => update({ notifications: value })}
            />
          </div>
          <div className="preference-actions">
            <button className="btn btn-ghost btn-sm" type="button" onClick={reset}>
              <Icon name="refresh" size={14} /> Reset all preferences
            </button>
          </div>
          <div className="card-note">
            <Icon name="info" size={14} /> The platform remains fully functional with preferences at their defaults.
          </div>
        </Card>

        <Card className="span-6">
          <SectionHeader title="System information" subtitle="Runtime and application details" icon="server" />
          {system ? (
            <div className="settings-list">
              <DefinitionRow label="Application">{system.application.name}</DefinitionRow>
              <DefinitionRow label="Version">{system.application.version}</DefinitionRow>
              <DefinitionRow label="Environment">{system.application.environment}</DefinitionRow>
              <DefinitionRow label="Python">{system.application.python}</DefinitionRow>
              <DefinitionRow label="Platform">{system.application.platform}</DefinitionRow>
              <DefinitionRow label="API uptime">{fmtUptime(system.application.uptime_seconds)}</DefinitionRow>
              <DefinitionRow label="Live mode">{mode}</DefinitionRow>
            </div>
          ) : (
            <div className="stack-skeleton">
              <Skeleton height={30} />
              <Skeleton height={30} />
              <Skeleton height={30} />
            </div>
          )}
        </Card>

        <Card className="span-6">
          <SectionHeader title="Model and retrieval" subtitle="ML and RAG configuration" icon="brain" />
          {system ? (
            <div className="settings-list">
              <DefinitionRow label="Model file">{system.ml.model_file}</DefinitionRow>
              <DefinitionRow label="Prediction horizon">{system.ml.horizon_minutes} minutes</DefinitionRow>
              <DefinitionRow label="Medium threshold">{fmtProbability(system.ml.thresholds?.medium, 1)}</DefinitionRow>
              <DefinitionRow label="High threshold">{fmtProbability(system.ml.thresholds?.high, 1)}</DefinitionRow>
              <DefinitionRow label="Trained on" tone="warn">
                {system.ml.trained_on}
              </DefinitionRow>
              <DefinitionRow label="Embedder">{system.rag.embedder}</DefinitionRow>
              <DefinitionRow label="Incident documents">{system.rag.documents}</DefinitionRow>
              <DefinitionRow label="Vector store">{system.rag.vector_store}</DefinitionRow>
            </div>
          ) : (
            <div className="stack-skeleton">
              <Skeleton height={30} />
              <Skeleton height={30} />
              <Skeleton height={30} />
            </div>
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> Evaluation report: PR-AUC {model?.pr_auc ?? "—"}, Brier {model?.brier ?? "—"}, high-cut precision{" "}
            {model?.at_high?.precision ?? "—"}. <Link to="/prediction" className="text-link">Open model quality</Link>
          </div>
        </Card>
      </div>

      <Card className="settings-provenance">
        <SectionHeader title="Data provenance and safe operation" subtitle="What this demo is and is not" icon="shield" />
        <div className="provenance-grid">
          <div>
            <Badge tone="purple">Synthetic model</Badge>
            <p>{report?.data_provenance || "Loading model evaluation report…"}</p>
          </div>
          <div>
            <Badge tone="warn">Small incident corpus</Badge>
            <p>The RAG corpus contains a small set of synthetic postmortems and runbooks. Add real documents to improve retrieval and cite them by source.</p>
          </div>
          <div>
            <Badge tone="ok">No browser secrets</Badge>
            <p>Only safe configuration is returned by <code>/api/system/info</code>. Database DSNs, credentials and model binaries are never exposed.</p>
          </div>
        </div>
      </Card>
    </>
  );
}
