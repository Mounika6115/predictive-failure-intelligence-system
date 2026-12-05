import React, { useEffect, useRef, useState } from "react";
import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  SectionHeader,
  Segmented,
  Slider,
  Spinner,
} from "../components/ui/Primitives.jsx";
import { RiskBadge } from "../components/ui/Primitives.jsx";
import { TrafficSweepChart } from "../components/charts/ChartKit.jsx";
import Icon from "../components/ui/Icon.jsx";
import { postJSON } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { fmtMetric, fmtPct, fmtProbability, isNum } from "../lib/format.js";

const TREND_OPTIONS = [
  { value: "steady", label: "Held steady" },
  { value: "rising", label: "Rising to level" },
];

function currentScenario(metrics) {
  return {
    cpu_pct: metrics && isNum(metrics.cpu) ? Math.round(metrics.cpu) : 40,
    mem_pct: metrics && isNum(metrics.mem) ? Math.round(metrics.mem) : 55,
    disk_pct: metrics && isNum(metrics.disk) ? Math.round(metrics.disk) : 50,
    db_connections: metrics && isNum(metrics.db_connections) ? Math.round(metrics.db_connections) : 30,
    traffic_multiplier: 1,
    trend: "steady",
  };
}

function CompareCard({ title, result, tone, highlight = false }) {
  if (!result) return null;
  return (
    <div className={`sim-compare-card sim-compare-${tone} ${highlight ? "is-highlight" : ""}`.trim()}>
      <div className="sim-compare-head">
        <span>{title}</span>
        <RiskBadge level={result.risk_level} />
      </div>
      <div className="sim-compare-value">{fmtProbability(result.probability, 1)}</div>
      <div className="sim-compare-caption">
        failure probability · range {fmtProbability(result.interval_low, 0)}–{fmtProbability(result.interval_high, 0)}
      </div>
      <div className="sim-compare-conditions">
        <span>CPU {fmtMetric(result.conditions.cpu, "%", 1)}</span>
        <span>Mem {fmtMetric(result.conditions.mem, "%", 1)}</span>
        <span>DB {fmtMetric(result.conditions.db_pct, "%", 1)}</span>
        <span>{fmtMetric(result.conditions.latency_ms, " ms", 0)}</span>
      </div>
    </div>
  );
}

function DeltaCell({ value, digits = 1, unit = "" }) {
  if (!isNum(value)) return <span className="muted">—</span>;
  const clean = Math.abs(value) < 0.05 ? 0 : value;
  return (
    <span className={clean > 0 ? "tone-danger" : clean < 0 ? "tone-ok" : "muted"}>
      {clean > 0 ? "+" : ""}
      {clean.toFixed(digits)}
      {unit}
    </span>
  );
}

export default function SimulationLab() {
  const { metrics, prediction, mode } = useLive();
  const [scenario, setScenario] = useState(() => currentScenario(metrics));
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const seeded = useRef(Boolean(metrics));

  useEffect(() => {
    if (metrics && !seeded.current) {
      seeded.current = true;
      setScenario(currentScenario(metrics));
    }
  }, [metrics]);

  useEffect(() => {
    let cancelled = false;
    const id = setTimeout(() => {
      setLoading(true);
      postJSON("/api/simulate", scenario)
        .then((data) => {
          if (cancelled) return;
          setResult(data);
          setError("");
        })
        .catch((err) => {
          if (!cancelled) setError(err.message || "Simulation failed");
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [scenario]);

  const set = (key) => (value) => setScenario((previous) => ({ ...previous, [key]: value }));
  const reset = () => {
    seeded.current = true;
    setScenario(currentScenario(metrics));
  };

  const delta = result?.delta_probability;
  const liveProbability = isNum(prediction?.probability) ? prediction.probability * 100 : null;
  const assumptions = result?.assumptions || [];

  return (
    <>
      <PageHeader
        eyebrow="Scenario workspace"
        title="What-If Simulation Lab"
        description="Modify resource pressure and incoming traffic, then score the scenario through the same feature pipeline and ML model as live telemetry."
        actions={
          <>
            <Badge tone="purple" icon="flask">Simulated data</Badge>
            <Badge tone="neutral" icon="activity">{mode === "replay" ? "Seeded from synthetic replay" : "Seeded from live metrics"}</Badge>
            <button className="btn btn-secondary btn-sm" type="button" onClick={reset}>
              <Icon name="refresh" size={14} /> Use current state
            </button>
          </>
        }
      />

      <div className="simulation-layout">
        <Card className="sim-controls-card">
          <SectionHeader
            title="Scenario controls"
            subtitle="Assumptions are applied before the model scores the window"
            icon="flask"
            actions={loading ? <Spinner size={15} /> : <Badge tone="neutral">Model scored</Badge>}
          />
          <Slider label="CPU load" value={scenario.cpu_pct} min={0} max={100} step={1} unit="%" onChange={set("cpu_pct")} help="Target CPU utilisation" />
          <Slider label="Memory usage" value={scenario.mem_pct} min={0} max={100} step={1} unit="%" onChange={set("mem_pct")} help="Resident memory pressure" />
          <Slider label="Disk utilisation" value={scenario.disk_pct} min={0} max={100} step={1} unit="%" onChange={set("disk_pct")} help="Monitored volume" />
          <Slider
            label="Database connections"
            value={scenario.db_connections}
            min={0}
            max={100}
            step={1}
            unit=""
            onChange={set("db_connections")}
            help="Active connections against the pool"
          />
          <Slider
            label="Incoming traffic"
            value={scenario.traffic_multiplier}
            min={0.5}
            max={4}
            step={0.1}
            unit="×"
            onChange={set("traffic_multiplier")}
            help="Multiplier on the simulated load"
          />
          <div className="sim-trend-block">
            <span className="slider-title">Trend</span>
            <Segmented options={TREND_OPTIONS} value={scenario.trend} onChange={set("trend")} label="Simulation trend" />
            <small>{scenario.trend === "rising" ? "The window ramps up to the selected levels." : "The window holds at the selected levels."}</small>
          </div>
          <div className="sim-current-state">
            <span className="tiny muted">Current monitored state</span>
            <div>
              <span>CPU {fmtMetric(metrics?.cpu, "%", 0)}</span>
              <span>Mem {fmtMetric(metrics?.mem, "%", 0)}</span>
              <span>DB {fmtMetric(metrics?.db_connections, "", 0)}</span>
              <span>Disk {fmtMetric(metrics?.disk, "%", 0)}</span>
            </div>
            {liveProbability != null ? <small>Live ML reading: {fmtPct(liveProbability, 1)}</small> : null}
          </div>
        </Card>

        <div className="sim-results">
          {error ? <ErrorState title="Simulation failed" message={error} onRetry={() => setScenario((s) => ({ ...s }))} /> : null}
          {!result && loading ? (
            <Card>
              <div className="sim-loading">
                <Spinner size={22} />
                <div>
                  <strong>Scoring scenario</strong>
                  <p>Building a synthetic 5-minute window and running the ML pipeline.</p>
                </div>
              </div>
            </Card>
          ) : result ? (
            <>
              <Card className="sim-compare-card-wrap">
                <SectionHeader
                  title="Before and after"
                  subtitle="Same model, same feature pipeline, different simulated conditions"
                  icon="gauge"
                  actions={<Badge tone="purple" icon="flask">Not live data</Badge>}
                />
                <div className="sim-compare-grid">
                  <CompareCard title="Current state, held steady" result={result.baseline} tone="neutral" />
                  <div className="sim-compare-arrow">
                    <Icon name="arrowRight" size={20} />
                  </div>
                  <CompareCard title="Your scenario" result={result.scenario} tone="scenario" highlight />
                </div>
                <div className="sim-delta-bar">
                  <div>
                    <span>Risk change</span>
                    <strong className={delta > 0 ? "tone-danger" : delta < 0 ? "tone-ok" : ""}>
                      {delta > 0 ? "+" : ""}
                      {fmtPct((delta || 0) * 100, 1)} points
                    </strong>
                  </div>
                  <p>
                    {delta > 0
                      ? "The simulated conditions increase the model's failure probability."
                      : delta < 0
                        ? "The simulated conditions reduce the model's failure probability."
                        : "The simulated conditions leave the probability essentially unchanged."}
                  </p>
                </div>
              </Card>

              <div className="sim-chart-grid">
                <Card className="span-7">
                  <SectionHeader
                    title="Risk versus incoming load"
                    subtitle="Traffic sweep while holding your other sliders fixed"
                    icon="trendUp"
                    actions={<Badge tone="neutral">{scenario.traffic_multiplier}× selected</Badge>}
                  />
                  <TrafficSweepChart data={result.sweep} currentMultiplier={scenario.traffic_multiplier} height={220} />
                  <div className="card-note">
                    <Icon name="info" size={14} /> The sweep varies traffic only; CPU, memory, disk and database sliders stay fixed.
                  </div>
                </Card>

                <Card className="span-5">
                  <SectionHeader title="Scenario assumptions" subtitle="Documented load model" icon="list" />
                  <ul className="assumption-list">
                    {assumptions.map((assumption) => (
                      <li key={assumption}>
                        <Icon name="checkCircle" size={14} /> {assumption}
                      </li>
                    ))}
                  </ul>
                  <div className="card-note">
                    <Icon name="shield" size={14} /> Results are labelled simulated everywhere and are not presented as live predictions.
                  </div>
                </Card>
              </div>

              <Card>
                <SectionHeader title="Scenario result detail" subtitle="Effective conditions and model output" icon="layers" />
                <div className="table-wrap">
                  <table className="data-table sim-table">
                    <thead>
                      <tr>
                        <th>Condition</th>
                        <th>Baseline</th>
                        <th>Scenario</th>
                        <th>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ["CPU", result.baseline.conditions.cpu, result.scenario.conditions.cpu, "%"],
                        ["Memory", result.baseline.conditions.mem, result.scenario.conditions.mem, "%"],
                        ["Disk", result.baseline.conditions.disk, result.scenario.conditions.disk, "%"],
                        ["DB pool", result.baseline.conditions.db_pct, result.scenario.conditions.db_pct, "%"],
                        ["Response time", result.baseline.conditions.latency_ms, result.scenario.conditions.latency_ms, " ms"],
                      ].map(([label, base, next, unit]) => (
                        <tr key={label}>
                          <td>{label}</td>
                          <td>{fmtMetric(base, unit, 1)}</td>
                          <td>{fmtMetric(next, unit, 1)}</td>
                          <td>
                            <DeltaCell value={next - base} unit={unit} digits={unit === " ms" ? 0 : 1} />
                          </td>
                        </tr>
                      ))}
                      <tr className="sim-table-total">
                        <td>Failure probability</td>
                        <td>{fmtProbability(result.baseline.probability, 1)}</td>
                        <td>{fmtProbability(result.scenario.probability, 1)}</td>
                        <td>
                          <DeltaCell value={result.delta_probability * 100} unit=" pts" />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="section-footnote">{result.label}. {assumptions.length ? `Assumptions: ${assumptions.join("; ")}.` : ""}</p>
              </Card>
            </>
          ) : (
            <Card>
              <EmptyState icon="flask" title="Waiting for a simulation result" description="Adjust a control to run the scenario through the model." />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
