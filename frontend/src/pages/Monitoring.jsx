import React, { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Card,
  DefinitionRow,
  EmptyState,
  ErrorState,
  PageHeader,
  ProgressBar,
  SectionHeader,
  Segmented,
  Skeleton,
  StatCard,
} from "../components/ui/Primitives.jsx";
import { LatencyTrendChart, ResourceTrendChart, Sparkline } from "../components/charts/ChartKit.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useEndpoint } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { usePreferences } from "../hooks/usePreferences.js";
import {
  downsampleSeries,
  fmtClock,
  fmtMetric,
  fmtPct,
  fmtRelative,
  isNum,
  mergeSeries,
  toPoint,
  utilizationTone,
} from "../lib/format.js";

const RANGE_OPTIONS = [
  { value: 300, label: "5 min" },
  { value: 900, label: "15 min" },
  { value: 3600, label: "1 hour" },
];

const SERIES = [
  { key: "cpu", label: "CPU", color: "#4f7df3" },
  { key: "mem", label: "Memory", color: "#8b5cf6" },
  { key: "disk", label: "Disk", color: "#0f766e" },
  { key: "db_pct", label: "DB connections", color: "#f59e0b" },
];

export default function Monitoring() {
  const { prefs } = usePreferences();
  const { history, latest, metrics, connected, mode } = useLive();
  const [range, setRange] = useState(prefs.defaultRange || 300);
  const { data: metricData, loading, error, refresh } = useEndpoint(`/api/metrics?seconds=${range}`, { interval: 10000 });
  const { data: system } = useEndpoint("/api/system/info", { interval: 30000 });

  useEffect(() => {
    setRange(prefs.defaultRange || 300);
  }, [prefs.defaultRange]);

  const rows = useMemo(() => {
    const merged = mergeSeries(metricData?.rows || [], history);
    return downsampleSeries(merged, 360).map(toPoint);
  }, [metricData, history]);

  const latestSamples = useMemo(
    () => [...history].slice(-6).reverse(),
    [history],
  );
  const spark = (key) => history.slice(-42).map((point) => point[key]).filter(isNum);
  const maxPoints = rows.length;

  return (
    <>
      <PageHeader
        eyebrow="Observability"
        title="Live System Monitoring"
        description="Real-time resource telemetry, response time and sampling health. Use the time window to inspect recent history without leaving the live feed."
        actions={
          <>
            <Badge tone={connected ? "ok" : "danger"} dot>
              {connected ? "Streaming" : "Disconnected"}
            </Badge>
            <Badge tone={mode === "replay" ? "purple" : "neutral"} icon={mode === "replay" ? "flask" : "activity"}>
              {mode === "replay" ? "Synthetic replay" : "Live system"}
            </Badge>
          </>
        }
      />

      <div className="toolbar-row">
        <div className="toolbar-group">
          <span className="toolbar-label">Time window</span>
          <Segmented options={RANGE_OPTIONS} value={range} onChange={setRange} label="Metric time window" />
        </div>
        <div className="toolbar-group">
          <span className="tiny muted">
            {latest?.ts ? `Last sample ${fmtRelative(latest.ts)}` : "Waiting for telemetry"} · {maxPoints} chart points
          </span>
          <button className="btn btn-secondary btn-sm" type="button" onClick={refresh} disabled={loading}>
            <Icon name="refresh" size={14} className={loading ? "spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error ? <ErrorState title="Metrics could not be loaded" message={error} onRetry={refresh} /> : null}

      <div className="kpi-grid monitor-kpis">
        <StatCard
          label="CPU utilisation"
          value={metrics ? fmtMetric(metrics.cpu, "", 1) : "—"}
          unit="%"
          icon="cpu"
          tone={utilizationTone(metrics?.cpu)}
          progress={metrics?.cpu}
          sub="Instantaneous system CPU"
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
          sub="Monitored storage volume"
          spark={<Sparkline values={spark("disk")} color="#0f766e" />}
        />
        <StatCard
          label="Database connections"
          value={metrics ? fmtMetric(metrics.db_connections, "", 0) : "—"}
          unit="conns"
          icon="database"
          tone={utilizationTone(metrics?.db_pct)}
          progress={metrics?.db_pct}
          sub={metrics ? `${fmtPct(metrics.db_pct, 1)} of pool capacity` : "Awaiting sample"}
          spark={<Sparkline values={spark("db_pct")} color="#f59e0b" />}
        />
        <StatCard
          label="Server response time"
          value={metrics ? fmtMetric(metrics.latency_ms, "", 0) : "—"}
          unit="ms"
          icon="clock"
          tone={metrics?.latency_ms >= 2000 ? "danger" : metrics?.latency_ms >= 800 ? "warn" : "ok"}
          progress={metrics ? Math.min((metrics.latency_ms / 2000) * 100, 100) : 0}
          sub="2,000 ms failure limit"
          spark={<Sparkline values={spark("latency_ms")} color="#ef4444" />}
        />
      </div>

      <div className="monitor-main-grid">
        <Card className="span-8">
          <SectionHeader
            title="Resource utilisation history"
            subtitle={`CPU, memory, disk and database pool pressure over the last ${RANGE_OPTIONS.find((r) => r.value === range)?.label}`}
            icon="activity"
            actions={<Badge tone="neutral">{rows.length} points</Badge>}
          />
          {loading && !rows.length ? (
            <div className="chart-skeleton">
              <Skeleton height={260} />
            </div>
          ) : rows.some((row) => isNum(row.cpu)) ? (
            <ResourceTrendChart data={rows} series={SERIES} height={280} />
          ) : (
            <EmptyState
              icon="activity"
              title="No metric history yet"
              description="The monitor is collecting samples. Charts populate as soon as the first bins arrive."
            />
          )}
          <div className="card-note">
            <Icon name="info" size={14} />
            Percentages are 0–100. The chart uses persisted samples from the monitoring repository and the live WebSocket buffer.
          </div>
        </Card>

        <Card className="span-4">
          <SectionHeader title="Live snapshot" subtitle="Current values and threshold state" icon="gauge" />
          {metrics ? (
            <div className="snapshot-list">
              {[
                { key: "cpu", label: "CPU", value: metrics.cpu, unit: "%", limit: 90 },
                { key: "mem", label: "Memory", value: metrics.mem, unit: "%", limit: 90 },
                { key: "disk", label: "Disk", value: metrics.disk, unit: "%", limit: 90 },
                { key: "db_pct", label: "DB pool", value: metrics.db_pct, unit: "%", limit: 85 },
              ].map((item) => {
                const tone = utilizationTone(item.value);
                return (
                  <div className="snapshot-row" key={item.key}>
                    <div className="snapshot-row-top">
                      <span>{item.label}</span>
                      <strong>
                        {fmtMetric(item.value, item.unit, 1)}
                        <small> / warning {item.limit}%</small>
                      </strong>
                    </div>
                    <ProgressBar value={item.value} tone={tone} />
                  </div>
                );
              })}
              <div className="snapshot-latency">
                <span>Response time</span>
                <strong className={metrics.latency_ms >= 2000 ? "tone-danger" : metrics.latency_ms >= 800 ? "tone-warn" : "tone-ok"}>
                  {fmtMetric(metrics.latency_ms, " ms", 0)}
                </strong>
              </div>
            </div>
          ) : (
            <EmptyState compact icon="clock" title="No sample yet" description="Waiting for the collector's first reading." />
          )}
          <div className="card-note">
            <Icon name="shield" size={14} /> Warning levels are UI thresholds; ML risk levels use model-selected cut-offs.
          </div>
        </Card>
      </div>

      <div className="monitor-secondary-grid">
        <Card className="span-7">
          <SectionHeader
            title="Server response time"
            subtitle="Latency probe with the hard failure limit"
            icon="trendUp"
            actions={<Badge tone={metrics?.latency_ms >= 2000 ? "danger" : "ok"}>{metrics?.latency_ms >= 2000 ? "Above limit" : "Within limit"}</Badge>}
          />
          {rows.some((row) => isNum(row.latency)) ? (
            <LatencyTrendChart data={rows} height={200} />
          ) : (
            <EmptyState compact icon="clock" title="Latency trend pending" description="Response time appears after the first collected samples." />
          )}
        </Card>

        <Card className="span-5">
          <SectionHeader title="System activity" subtitle="Latest telemetry samples" icon="server" />
          {latestSamples.length ? (
            <div className="activity-table-wrap">
              <table className="data-table compact-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>CPU</th>
                    <th>Memory</th>
                    <th>Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {latestSamples.map((sample) => (
                    <tr key={sample.ts}>
                      <td className="mono">{fmtClock(sample.ts)}</td>
                      <td>{fmtPct(sample.cpu, 1)}</td>
                      <td>{fmtPct(sample.mem, 1)}</td>
                      <td>{fmtMetric(sample.latency_ms, " ms", 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState compact icon="activity" title="No activity yet" description="Samples will appear here as the monitor runs." />
          )}
          <div className="activity-meta">
            <span>
              <span className={`status-dot ${connected ? "is-on" : "is-off"}`} /> WebSocket {connected ? "connected" : "reconnecting"}
            </span>
            <span>Collection source: {latest?.label || (mode === "replay" ? "synthetic replay" : "live metrics")}</span>
          </div>
        </Card>
      </div>

      <div className="monitor-config-grid">
        <Card className="span-6">
          <SectionHeader title="Monitoring configuration" subtitle="Server-side collection settings" icon="settings" />
          {system ? (
            <div className="facts-grid">
              <DefinitionRow label="Collection interval">{system.monitoring.collect_interval_seconds}s</DefinitionRow>
              <DefinitionRow label="Latency probe">{system.monitoring.probe_url}</DefinitionRow>
              <DefinitionRow label="Disk path">{system.monitoring.disk_path}</DefinitionRow>
              <DefinitionRow label="DB ports">{system.monitoring.db_ports.join(", ")}</DefinitionRow>
              <DefinitionRow label="Max DB connections">{system.monitoring.db_max_connections}</DefinitionRow>
              <DefinitionRow label="Repository">{system.monitoring.db_engine}</DefinitionRow>
              <DefinitionRow label="Monitor enabled" tone={system.monitoring.enabled ? "ok" : "danger"}>
                {system.monitoring.enabled ? "Yes" : "No"}
              </DefinitionRow>
              <DefinitionRow label="Current mode" tone={system.monitoring.mode === "replay" ? "warn" : "ok"}>
                {system.monitoring.mode}
              </DefinitionRow>
            </div>
          ) : (
            <div className="chart-skeleton">
              <Skeleton height={120} />
            </div>
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> These settings are read from the running backend. Change them with environment variables and restart the API.
          </div>
        </Card>

        <Card className="span-6">
          <SectionHeader title="Data quality and coverage" subtitle="How complete is the live picture?" icon="layers" />
          <div className="quality-grid">
            <div className="quality-tile">
              <span>Chart window</span>
              <strong>{RANGE_OPTIONS.find((r) => r.value === range)?.label}</strong>
              <small>{rows.length} rendered points</small>
            </div>
            <div className="quality-tile">
              <span>Live buffer</span>
              <strong>{history.length}</strong>
              <small>samples since page load</small>
            </div>
            <div className="quality-tile">
              <span>Prediction bins</span>
              <strong>{latest?.prediction?.history_bins ?? "—"}</strong>
              <small>of 30 required</small>
            </div>
            <div className="quality-tile">
              <span>Last sample</span>
              <strong>{latest?.ts ? fmtClock(latest.ts) : "—"}</strong>
              <small>{latest?.ts ? fmtRelative(latest.ts) : "no telemetry"}</small>
            </div>
          </div>
          <div className="quality-note">
            <span className="status-dot is-on" /> Auto-refreshing every 10 seconds while this page is visible.
          </div>
        </Card>
      </div>
    </>
  );
}
