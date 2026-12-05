import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  DefinitionRow,
  EmptyState,
  PageHeader,
  ProgressBar,
  RiskBadge,
  SectionHeader,
  StatCard,
} from "../components/ui/Primitives.jsx";
import { RiskGauge, RiskIntervalBar } from "../components/ui/RiskGauge.jsx";
import { RiskTrendChart, Sparkline } from "../components/charts/ChartKit.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useLive } from "../context/LiveContext.jsx";
import { useEndpoint } from "../api.js";
import {
  fmtClock,
  fmtMetric,
  fmtPct,
  fmtProbability,
  fmtRelative,
  isNum,
  utilizationTone,
} from "../lib/format.js";
import { alertSeverity, deriveHealth, deriveWarnings, SEVERITY_META } from "../lib/insights.js";

function MiniAlert({ alert }) {
  const severity = alertSeverity(alert);
  const meta = SEVERITY_META[severity];
  return (
    <div className="alert-list-row">
      <span className={`alert-symbol severity-${severity}`}>
        <Icon name={severity === "critical" ? "alertTriangle" : "alertCircle"} size={16} />
      </span>
      <div className="alert-list-main">
        <div className="alert-list-title">
          <Badge tone={meta.tone}>{meta.label}</Badge>
          <span className="muted">{fmtRelative(alert.ts)}</span>
        </div>
        <p>{alert.message}</p>
        <span className="tiny muted">Source: {alert.source}</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { prediction, metrics, alerts, history, status, mode, connected, latest } = useLive();
  const { data: similar } = useEndpoint("/api/incidents/similar?k=3", { interval: 20000 });
  const warming = !prediction || prediction.status === "warming_up";
  const health = deriveHealth(prediction, metrics, alerts);
  const warnings = useMemo(() => deriveWarnings(prediction, metrics, alerts), [prediction, metrics, alerts]);
  const incidents = similar?.results || [];
  const recentAlerts = alerts.slice(0, 4);
  const topFactor = prediction?.top_factors?.[0];
  const maxContribution = Math.max(...(prediction?.top_factors || []).map((f) => f.contribution), 0.01);
  const confidence = isNum(prediction?.confidence) ? prediction.confidence * 100 : null;
  const criticalCount = alerts.filter((a) => alertSeverity(a) === "critical").length;

  const spark = (key) => history.slice(-42).map((point) => point[key]).filter(isNum);

  return (
    <>
      <PageHeader
        eyebrow="Operations overview"
        title="Executive Dashboard"
        description="A consolidated view of system health, ML failure risk, live resource pressure and recent operational intelligence."
        actions={
          <>
            <Badge tone={connected ? "ok" : "danger"} dot>
              {connected ? "Live telemetry" : "Feed reconnecting"}
            </Badge>
            <Badge tone={mode === "replay" ? "purple" : "neutral"} icon={mode === "replay" ? "flask" : "activity"}>
              {mode === "replay" ? "Synthetic replay" : "Production-like live mode"}
            </Badge>
            <Link to="/monitoring" className="btn btn-secondary btn-sm">
              <Icon name="activity" size={14} /> Open monitoring
            </Link>
          </>
        }
      />

      <div className="dashboard-hero-grid">
        <Card className="risk-hero-card">
          <SectionHeader
            title="ML failure assessment"
            subtitle={`Predicts a failure within the next ${prediction?.horizon_minutes ?? 15} minutes`}
            icon="brain"
            actions={<Badge tone="info" icon="cpu">ML output</Badge>}
          />
          {warming ? (
            <div className="risk-hero-warming">
              <EmptyState
                compact
                icon="clock"
                title="Building the first prediction window"
                description="The model needs roughly a minute of resampled 10-second history before it can score a window. Live metrics below are already updating."
              />
            </div>
          ) : (
            <>
              <RiskGauge prediction={prediction} />
              <RiskIntervalBar prediction={prediction} />
              <div className="risk-facts-grid">
                <div className="risk-fact">
                  <span>Confidence</span>
                  <strong>{confidence == null ? "—" : fmtPct(confidence, 0)}</strong>
                  <small>{prediction.warming_up ? "History still warming up" : "Interval width × coverage"}</small>
                </div>
                <div className="risk-fact">
                  <span>Anomaly signal</span>
                  <strong>{prediction.anomaly?.flag ? "Detected" : "Normal"}</strong>
                  <small>Isolation Forest, independent of risk</small>
                </div>
                <div className="risk-fact">
                  <span>Time to limit</span>
                  <strong>{prediction.eta ? `${prediction.eta.minutes} min` : "None"}</strong>
                  <small>{prediction.eta ? prediction.eta.label : "No limit approaching"}</small>
                </div>
              </div>
              <div className="risk-hero-footer">
                <span className="tiny muted">
                  Probability comes from the trained model only. LLM explanations never change these numbers.
                </span>
                <Link to="/prediction" className="text-link">
                  Prediction Center <Icon name="arrowRight" size={14} />
                </Link>
              </div>
            </>
          )}
        </Card>

        <Card className="health-card">
          <SectionHeader title="Overall system health" subtitle="Composite operational posture" icon="shield" />
          <div className="health-score-row">
            <div className={`health-score tone-${health.tone}`}>
              <span>{health.score == null ? "—" : health.score}</span>
              <small>/ 100</small>
            </div>
            <div className="health-score-copy">
              <Badge tone={health.tone} dot>
                {health.label}
              </Badge>
              <p>{health.detail}</p>
            </div>
          </div>
          <ProgressBar value={health.score ?? 0} tone={health.tone} height={8} label="Composite system health" />
          <div className="health-facts">
            <DefinitionRow label="Feed" tone={connected ? "ok" : "danger"}>
              {connected ? "Connected" : "Reconnecting"}
            </DefinitionRow>
            <DefinitionRow label="Mode" tone={mode === "replay" ? "warn" : "ok"}>
              {mode === "replay" ? "Synthetic replay" : "Live metrics"}
            </DefinitionRow>
            <DefinitionRow label="LLM" tone={status?.llm?.available ? "ok" : "neutral"}>
              {status ? (status.llm.available ? status.llm.model : "Off · deterministic templates") : "Checking…"}
            </DefinitionRow>
            <DefinitionRow label="RAG corpus" tone="info">
              {status ? `${status.documents} documents · ${status.embedder}` : "Loading…"}
            </DefinitionRow>
            <DefinitionRow label="Last sample">{latest?.ts ? fmtClock(latest.ts) : "—"}</DefinitionRow>
          </div>
        </Card>

        <Card className="alerts-snapshot-card">
          <SectionHeader
            title="Active alerts"
            subtitle={`${alerts.length} stored · ${criticalCount} critical`}
            icon="bell"
            actions={
              <Link to="/alerts" className="text-link">
                Alert Center <Icon name="arrowRight" size={14} />
              </Link>
            }
          />
          {recentAlerts.length ? (
            <div className="alert-list compact-list">
              {recentAlerts.map((alert, index) => (
                <MiniAlert alert={alert} key={`${alert.ts}-${index}`} />
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              icon="checkCircle"
              title="No stored alerts"
              description="Alert rules raise a record when the ML risk escalates. The feed is monitored continuously."
            />
          )}
          <div className="card-note">
            <Icon name="info" size={14} />
            Alerts are persisted with severity, message, source and timestamp.
          </div>
        </Card>
      </div>

      <div className="kpi-grid">
        <StatCard
          label="CPU utilisation"
          value={metrics ? fmtMetric(metrics.cpu, "", 1) : "—"}
          unit="%"
          icon="cpu"
          tone={utilizationTone(metrics?.cpu)}
          progress={metrics?.cpu}
          sub="Current instant sample"
          spark={<Sparkline values={spark("cpu")} color="#4f7df3" />}
        />
        <StatCard
          label="Memory usage"
          value={metrics ? fmtMetric(metrics.mem, "", 1) : "—"}
          unit="%"
          icon="memory"
          tone={utilizationTone(metrics?.mem)}
          progress={metrics?.mem}
          sub="Resident memory pressure"
          spark={<Sparkline values={spark("mem")} color="#8b5cf6" />}
        />
        <StatCard
          label="Disk utilisation"
          value={metrics ? fmtMetric(metrics.disk, "", 1) : "—"}
          unit="%"
          icon="disk"
          tone={utilizationTone(metrics?.disk)}
          progress={metrics?.disk}
          sub="Monitored volume"
          spark={<Sparkline values={spark("disk")} color="#0f766e" />}
        />
        <StatCard
          label="Database connections"
          value={metrics ? fmtMetric(metrics.db_connections, "", 0) : "—"}
          unit="conns"
          icon="database"
          tone={utilizationTone(metrics?.db_pct)}
          progress={metrics?.db_pct}
          sub={metrics ? `${fmtPct(metrics.db_pct, 1)} of the configured pool` : "Awaiting sample"}
          spark={<Sparkline values={spark("db_pct")} color="#f59e0b" />}
        />
        <StatCard
          label="Response time"
          value={metrics ? fmtMetric(metrics.latency_ms, "", 0) : "—"}
          unit="ms"
          icon="clock"
          tone={metrics?.latency_ms >= 2000 ? "danger" : metrics?.latency_ms >= 800 ? "warn" : "ok"}
          progress={metrics ? Math.min((metrics.latency_ms / 2000) * 100, 100) : 0}
          sub="Failure limit at 2,000 ms"
          spark={<Sparkline values={spark("latency_ms")} color="#ef4444" />}
        />
        <StatCard
          label="Stored alerts"
          value={alerts.length}
          icon="bell"
          tone={criticalCount ? "danger" : alerts.length ? "warn" : "ok"}
          sub={criticalCount ? `${criticalCount} critical · ${alerts.length - criticalCount} warning` : alerts.length ? "Warnings only" : "No active alert records"}
          spark={
            <span className={`mini-status tone-${criticalCount ? "danger" : alerts.length ? "warn" : "ok"}`}>
              <span />
              {criticalCount ? "Action" : alerts.length ? "Watch" : "Clear"}
            </span>
          }
        />
      </div>

      <div className="dashboard-main-grid">
        <Card>
          <SectionHeader
            title="System health trend"
            subtitle="Failure probability over time, with model risk bands and the 80% uncertainty interval"
            icon="trendUp"
            actions={<Badge tone="neutral">{history.length} live points</Badge>}
          />
          {history.some((point) => isNum(point.prob)) ? (
            <RiskTrendChart data={history} thresholds={prediction?.thresholds} height={286} />
          ) : (
            <EmptyState
              icon="activity"
              title="Risk trend will appear here"
              description="Waiting for the first ML prediction. Historical samples from the last five minutes are loaded automatically."
            />
          )}
        </Card>

        <Card>
          <SectionHeader
            title="Prediction summary"
            subtitle="What the current window means"
            icon="gauge"
            actions={
              <Link to="/prediction" className="text-link">
                Details <Icon name="arrowRight" size={14} />
              </Link>
            }
          />
          {warming ? (
            <EmptyState compact icon="clock" title="Prediction warming up" description="This card fills in after the first stable window." />
          ) : (
            <>
              <div className="prediction-summary-head">
                <div>
                  <div className="summary-probability">{fmtProbability(prediction.probability, 1)}</div>
                  <div className="tiny muted">failure probability</div>
                </div>
                <RiskBadge level={prediction.risk_level} />
              </div>
              <div className="prediction-facts">
                <DefinitionRow label="Horizon">{prediction.horizon_minutes} minutes</DefinitionRow>
                <DefinitionRow label="History bins">{prediction.history_bins} / 30</DefinitionRow>
                <DefinitionRow label="Confidence">{confidence == null ? "—" : fmtPct(confidence, 0)}</DefinitionRow>
                <DefinitionRow label="Anomaly score">{isNum(prediction.anomaly?.score) ? prediction.anomaly.score.toFixed(3) : "—"}</DefinitionRow>
                <DefinitionRow label="Model source" tone="info">
                  Synthetic-trained ensemble
                </DefinitionRow>
              </div>
              <div className="top-driver">
                <div className="top-driver-label">
                  <span>Top contributing signal</span>
                  <strong>{topFactor ? `${fmtPct(topFactor.contribution * 100, 1)} risk points` : "None"}</strong>
                </div>
                {topFactor ? (
                  <>
                    <p>{topFactor.text}</p>
                    <ProgressBar value={(topFactor.contribution / maxContribution) * 100} tone="danger" />
                  </>
                ) : (
                  <p className="muted tiny">No single metric is materially driving the current risk.</p>
                )}
              </div>
              <div className="card-note">
                <Icon name="shield" size={14} /> ML probabilities and factor attributions are computed server-side. The language model only explains them.
              </div>
            </>
          )}
        </Card>
      </div>

      <div className="dashboard-lower-grid">
        <Card>
          <SectionHeader
            title="Recent incident intelligence"
            subtitle="Closest historical matches retrieved from the RAG corpus"
            icon="search"
            actions={
              <Link to="/incidents" className="text-link">
                Incident Intelligence <Icon name="arrowRight" size={14} />
              </Link>
            }
          />
          {incidents.length ? (
            <div className="incident-preview-list">
              {incidents.map((incident) => (
                <Link to="/incidents" className="incident-preview" key={incident.doc_id}>
                  <div className="incident-preview-top">
                    <span className="incident-id">{incident.doc_id}</span>
                    <Badge tone={incident.type === "runbook" ? "info" : "purple"}>{incident.type}</Badge>
                    <span className="incident-match">{Math.round(incident.score * 100)}% match</span>
                  </div>
                  <strong>{incident.title}</strong>
                  <p>{incident.snippet?.slice(0, 180)}…</p>
                  <span className="tiny muted">
                    {incident.section} · {incident.source}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              icon="book"
              title="No similar incidents surfaced"
              description="Retrieval runs when the ML assessment identifies dominant risk factors. Try the searchable incident library."
              action={
                <Link to="/incidents" className="btn btn-secondary btn-sm">
                  Open incident library
                </Link>
              }
            />
          )}
        </Card>

        <Card>
          <SectionHeader
            title="Critical system warnings"
            subtitle="Signals that deserve immediate review"
            icon="alertTriangle"
            actions={<Badge tone={warnings.length ? "warn" : "ok"}>{warnings.length ? `${warnings.length} open` : "All clear"}</Badge>}
          />
          {warnings.length ? (
            <div className="warning-list">
              {warnings.slice(0, 5).map((warning) => (
                <div className={`warning-row warning-${warning.level}`} key={warning.id}>
                  <span className="warning-icon">
                    <Icon name={warning.level === "critical" ? "alertTriangle" : "alertCircle"} size={17} />
                  </span>
                  <div>
                    <strong>{warning.title}</strong>
                    <p>{warning.detail}</p>
                    <span className="tiny muted">{warning.source}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon="checkCircle"
              title="No critical warnings"
              description="Resource levels are below warning thresholds and the current ML risk is not elevated."
            />
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> Warnings combine the ML risk, live metric thresholds and stored critical alerts. No synthetic alerts are created in the UI.
          </div>
        </Card>
      </div>

      <div className="dashboard-footer-note">
        <span>
          <Icon name="info" size={14} /> All probabilities shown on this page come from the trained ML model. The returned explanation is advisory and is
          never used to calculate risk.
        </span>
        <span>
          {metrics && latest?.ts ? `Last telemetry sample ${fmtClock(latest.ts)} · ${mode === "replay" ? "synthetic replay" : "live system"}.` : "Waiting for telemetry."}
        </span>
      </div>
    </>
  );
}
