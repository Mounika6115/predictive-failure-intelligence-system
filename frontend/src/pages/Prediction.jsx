import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  DefinitionRow,
  EmptyState,
  ErrorState,
  PageHeader,
  ProgressBar,
  RiskBadge,
  SectionHeader,
  Segmented,
  Skeleton,
} from "../components/ui/Primitives.jsx";
import { RiskGauge, RiskIntervalBar } from "../components/ui/RiskGauge.jsx";
import { ReliabilityChart, RiskTrendChart } from "../components/charts/ChartKit.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useEndpoint, useExplanation } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { downsampleSeries, fmtMetric, fmtPct, fmtProbability, isNum, mergeSeries, riskMeta, toPoint } from "../lib/format.js";
import { failureCategories } from "../lib/insights.js";

const RISK_RANGES = [
  { value: 900, label: "15 min" },
  { value: 3600, label: "1 hour" },
];

function RiskScale({ prediction }) {
  if (!prediction || prediction.status === "warming_up") return null;
  const med = (prediction.thresholds?.medium ?? 0.1) * 100;
  const high = (prediction.thresholds?.high ?? 0.45) * 100;
  const value = (prediction.probability || 0) * 100;
  return (
    <div className="risk-scale">
      <div className="risk-scale-head">
        <span>Risk classification</span>
        <strong>{fmtProbability(prediction.probability, 1)}</strong>
      </div>
      <div className="risk-scale-track" aria-hidden="true">
        <span className="risk-scale-low" style={{ width: `${med}%` }} />
        <span className="risk-scale-medium" style={{ width: `${Math.max(high - med, 0)}%` }} />
        <span className="risk-scale-high" style={{ width: `${Math.max(100 - high, 0)}%` }} />
        <span className="risk-scale-marker" style={{ left: `${Math.min(Math.max(value, 0), 100)}%` }} />
      </div>
      <div className="risk-scale-labels">
        <span>Low · 0–{med.toFixed(0)}%</span>
        <span>Medium · {med.toFixed(0)}–{high.toFixed(0)}%</span>
        <span>High · {high.toFixed(0)}%+</span>
      </div>
    </div>
  );
}

function FactorRow({ factor, max }) {
  const ratio = Math.max(0, factor.contribution || 0) / (max || 0.01);
  return (
    <div className="factor-row">
      <div className="factor-row-top">
        <div>
          <strong>{factor.label}</strong>
          <span className="factor-reading">
            {fmtMetric(factor.current, factor.unit, 1)} · trend {factor.trend_per_min > 0 ? "+" : ""}
            {factor.trend_per_min}/min
          </span>
        </div>
        <Badge tone={factor.contribution >= 0.1 ? "danger" : factor.contribution >= 0.03 ? "warn" : "neutral"}>
          {fmtPct(factor.contribution * 100, 1)} pts
        </Badge>
      </div>
      <ProgressBar value={ratio * 100} tone={factor.contribution >= 0.1 ? "danger" : "warn"} />
      <div className="tiny muted">
        Removing this metric's contribution lowers the model probability by {fmtPct(factor.contribution * 100, 1)} points.
      </div>
    </div>
  );
}

export default function Prediction() {
  const { prediction: livePrediction, history, latest } = useLive();
  const [range, setRange] = useState(900);
  const { data: current, error: currentError, refresh: refreshCurrent } = useEndpoint("/api/prediction/current", { interval: 5000 });
  const { data: predictionHistory } = useEndpoint(`/api/predictions?seconds=${range}`, { interval: 15000 });
  const { data: report } = useEndpoint("/api/model/report", { interval: 60000 });
  const prediction = current && isNum(current.probability) ? current : livePrediction;
  const { data: explanation, loading: explanationLoading, error: explanationError, refresh: refreshExplanation } = useExplanation(prediction?.risk_level);
  const warming = !prediction || prediction.status === "warming_up";

  const riskPoints = useMemo(() => {
    const rows = mergeSeries(predictionHistory?.rows || [], history);
    return downsampleSeries(rows, 300).map(toPoint).filter((point) => isNum(point.prob));
  }, [predictionHistory, history]);

  const factors = useMemo(() => {
    const source = prediction?.top_factors?.length ? prediction.top_factors : (prediction?.all_factors || []).filter((f) => f.contribution >= 0.01).slice(0, 3);
    return source;
  }, [prediction]);
  const categories = useMemo(() => failureCategories({ ...prediction, top_factors: factors }), [prediction, factors]);
  const maxContribution = Math.max(...factors.map((f) => f.contribution), 0.01);
  const confidence = isNum(prediction?.confidence) ? prediction.confidence * 100 : null;
  const medPct = (prediction?.thresholds?.medium ?? 0.1) * 100;
  const highPct = (prediction?.thresholds?.high ?? 0.45) * 100;
  const meta = riskMeta(prediction?.risk_level);
  const model = report?.model;
  const baselines = report?.baselines;
  const unseen = report?.unseen_scenario_pr_auc ? Object.values(report.unseen_scenario_pr_auc) : [];

  return (
    <>
      <PageHeader
        eyebrow="Machine learning"
        title="Failure Prediction Center"
        description="Inspect the model's probability, uncertainty, selected risk band, contributing metrics and time-to-limit estimate. The LLM layer is shown separately and cannot alter these numbers."
        actions={
          <>
            <Badge tone="info" icon="brain">ML model output</Badge>
            <Badge tone="neutral" icon="layers">Trained on synthetic failures</Badge>
            <Link to="/simulation" className="btn btn-secondary btn-sm">
              <Icon name="flask" size={14} /> Test a what-if scenario
            </Link>
          </>
        }
      />

      {currentError ? <ErrorState title="Current prediction unavailable" message={currentError} onRetry={refreshCurrent} /> : null}

      <div className="prediction-hero-grid">
        <Card className="prediction-score-card">
          <SectionHeader
            title="Failure probability"
            subtitle={warming ? "Waiting for a complete feature window" : `Probability within ${prediction.horizon_minutes} minutes`}
            icon="gauge"
            actions={<RiskBadge level={prediction?.risk_level || "none"} />}
          />
          {warming ? (
            <EmptyState
              icon="clock"
              title="Prediction warming up"
              description="The backend needs roughly a minute of 10-second bins before the model can score. Monitoring data continues to stream."
              action={
                <Link to="/monitoring" className="btn btn-secondary btn-sm">
                  View live monitoring
                </Link>
              }
            />
          ) : (
            <>
              <RiskGauge prediction={prediction} />
              <RiskIntervalBar prediction={prediction} />
              <div className="score-facts">
                <div>
                  <span>Classification</span>
                  <strong className={`tone-${meta.tone}`}>{meta.label}</strong>
                  <small>Selected by calibrated cut-offs</small>
                </div>
                <div>
                  <span>Confidence</span>
                  <strong>{confidence == null ? "—" : fmtPct(confidence, 0)}</strong>
                  <small>History coverage × interval quality</small>
                </div>
                <div>
                  <span>Interval width</span>
                  <strong>{isNum(prediction.uncertainty) ? `${(prediction.uncertainty * 100).toFixed(1)} pts` : "—"}</strong>
                  <small>80% model disagreement</small>
                </div>
              </div>
            </>
          )}
        </Card>

        <Card>
          <SectionHeader title="Risk classification" subtitle="Where the model lands and why" icon="shield" />
          {warming ? (
            <Skeleton height={160} />
          ) : (
            <>
              <RiskScale prediction={prediction} />
              <div className="classification-notes">
                <div className={`classification-chip ${meta.tone}`}>
                  <span className="classification-dot" />
                  <div>
                    <strong>{meta.label}</strong>
                    <small>
                      Current probability {fmtProbability(prediction.probability, 1)} · medium starts at {medPct.toFixed(0)}%, high at{" "}
                      {highPct.toFixed(0)}%
                    </small>
                  </div>
                </div>
                <DefinitionRow label="Anomaly signal" tone={prediction.anomaly?.flag ? "danger" : "ok"}>
                  {prediction.anomaly?.flag ? "Unusual behaviour detected" : "Within healthy patterns"}
                </DefinitionRow>
                <DefinitionRow label="Anomaly score">{isNum(prediction.anomaly?.score) ? prediction.anomaly.score.toFixed(3) : "—"}</DefinitionRow>
                <DefinitionRow label="History bins">{prediction.history_bins} / 30</DefinitionRow>
                <DefinitionRow label="Still warming up">{prediction.warming_up ? "Yes" : "No"}</DefinitionRow>
              </div>
              <div className="card-note">
                <Icon name="info" size={14} /> The thresholds are selected on validation data, not typed in by hand.
              </div>
            </>
          )}
        </Card>

        <Card>
          <SectionHeader title="Time to limit" subtitle="Trend extrapolation, clearly separated from ML" icon="clock" />
          {warming ? (
            <Skeleton height={120} />
          ) : prediction.eta ? (
            <div className="eta-card">
              <div className="eta-value">
                {prediction.eta.minutes}
                <small>min</small>
              </div>
              <p>
                <strong>{prediction.eta.label}</strong> would reach its limit if the current slope continues.
              </p>
              <Badge tone="warn" icon="trendUp">Linear extrapolation</Badge>
              <div className="eta-detail">Method: {prediction.eta.method}. This is not an ML probability.</div>
            </div>
          ) : (
            <EmptyState compact icon="checkCircle" title="No limit approaching" description="No monitored resource is rising fast enough to produce an ETA at the current risk level." />
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> An ETA is only shown when risk is at least Medium and a metric is trending upward.
          </div>
        </Card>
      </div>

      <div className="prediction-chart-row">
        <Card className="span-8">
          <SectionHeader
            title="Risk trend"
            subtitle="Persisted model predictions, with the live interval band"
            icon="trendUp"
            actions={<Segmented options={RISK_RANGES} value={range} onChange={setRange} label="Prediction history range" />}
          />
          {riskPoints.length ? (
            <RiskTrendChart data={riskPoints} thresholds={prediction?.thresholds} height={280} />
          ) : (
            <EmptyState
              icon="activity"
              title="No prediction history yet"
              description="Predictions are persisted by the monitor loop. The chart appears after the next prediction tick."
            />
          )}
        </Card>

        <Card className="span-4">
          <SectionHeader title="Failure categories" subtitle="ML attribution, not an LLM guess" icon="layers" />
          {categories.length ? (
            <div className="category-list">
              {categories.map((category) => (
                <div className="category-row" key={category.key}>
                  <div className="category-top">
                    <span className="category-icon">
                      <Icon
                        name={
                          category.key === "cpu"
                            ? "cpu"
                            : category.key === "mem"
                              ? "memory"
                              : category.key === "disk"
                                ? "disk"
                                : category.key === "db_pct"
                                  ? "database"
                                  : "clock"
                        }
                        size={16}
                      />
                    </span>
                    <div>
                      <strong>{category.label}</strong>
                      <small>{category.detail}</small>
                    </div>
                    <span className="category-points">{fmtPct(category.points, 1)} pts</span>
                  </div>
                  <ProgressBar value={(category.contribution / maxContribution) * 100} tone={category.contribution >= 0.1 ? "danger" : "warn"} />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact icon="checkCircle" title="No dominant category" description="No monitored metric is materially contributing to the current probability." />
          )}
          <div className="card-note">
            <Icon name="info" size={14} /> Contributions are measured by resetting one metric at a time to its healthy baseline and re-scoring.
          </div>
        </Card>
      </div>

      <div className="prediction-detail-grid">
        <Card className="span-7">
          <SectionHeader
            title="Why the model thinks so"
            subtitle="Reason codes behind the probability"
            icon="list"
            actions={<Badge tone="neutral">{factors.length} contributing signals</Badge>}
          />
          {factors.length ? (
            <div className="factor-list">
              {factors.map((factor) => (
                <FactorRow factor={factor} max={maxContribution} key={factor.metric} />
              ))}
            </div>
          ) : (
            <EmptyState icon="checkCircle" title="No strong signal" description="The model does not see a dominant metric. That is expected at low risk." />
          )}
          <p className="section-footnote">
            ML-generated. These values come from the predictor's baseline-substitution attribution, not from the language model.
          </p>
        </Card>

        <Card className="span-5 llm-card">
          <SectionHeader
            title="LLM explanation"
            subtitle="Advisory narrative only"
            icon="sparkles"
            actions={
              <Badge tone={explanation?.generated_by === "template" ? "neutral" : "purple"} icon="sparkles">
                {explanation?.generated_by === "template" ? "Template fallback" : explanation?.generated_by || "Loading"}
              </Badge>
            }
          />
          {explanationLoading && !explanation ? (
            <Skeleton height={140} />
          ) : explanationError && !explanation ? (
            <ErrorState title="Explanation unavailable" message={explanationError} onRetry={refreshExplanation} />
          ) : explanation?.status === "warming_up" ? (
            <EmptyState compact icon="clock" title="Waiting for risk data" description="The explanation is generated once a prediction exists." />
          ) : explanation ? (
            <>
              <div className="llm-guardrail-row">
                <Badge tone={explanation.guardrail?.rejected ? "danger" : "ok"} icon={explanation.guardrail?.rejected ? "alertTriangle" : "shield"}>
                  {explanation.guardrail?.rejected ? "LLM output rejected" : "Number guardrail passed"}
                </Badge>
                <Badge tone="neutral">{explanation.guardrail?.checked ? "Checked" : "Not needed for low risk"}</Badge>
              </div>
              <div className="llm-text">
                {String(explanation.text || "")
                  .split(/\r?\n/)
                  .filter(Boolean)
                  .slice(0, 8)
                  .map((line, index) => (
                    <p key={index}>
                      {line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
                        part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>,
                      )}
                    </p>
                  ))}
              </div>
              <Link to="/recommendations" className="text-link">
                Open full recommendations <Icon name="arrowRight" size={14} />
              </Link>
            </>
          ) : (
            <EmptyState compact icon="sparkles" title="No narrative available" description="Use the refresh action or open the Recommendations page." />
          )}
          <div className="card-note">
            <Icon name="shield" size={14} /> The LLM receives a fact sheet and may only explain it. Any invented number is rejected by the guardrail.
          </div>
        </Card>
      </div>

      <Card className="model-quality-card">
        <SectionHeader
          title="Model quality and provenance"
          subtitle="Held-out evaluation on synthetic failure runs"
          icon="shield"
          actions={<Badge tone="purple" icon="info">Synthetic data</Badge>}
        />
        {report ? (
          <>
            <p className="provenance-note">{report.data_provenance}</p>
            <div className="quality-stat-grid">
              <div className="report-stat">
                <span>PR-AUC</span>
                <strong>{model?.pr_auc ?? "—"}</strong>
                <small>precision-recall balance</small>
              </div>
              <div className="report-stat">
                <span>ROC-AUC</span>
                <strong>{model?.roc_auc ?? "—"}</strong>
                <small>ranking quality</small>
              </div>
              <div className="report-stat">
                <span>Brier score</span>
                <strong>{model?.brier ?? "—"}</strong>
                <small>lower is better</small>
              </div>
              <div className="report-stat">
                <span>High-cut precision</span>
                <strong>{model?.at_high?.precision ?? "—"}</strong>
                <small>at threshold {model?.at_high?.threshold ?? "—"}</small>
              </div>
              <div className="report-stat">
                <span>High-cut recall</span>
                <strong>{model?.at_high?.recall ?? "—"}</strong>
                <small>failure windows caught</small>
              </div>
              <div className="report-stat">
                <span>False alarms</span>
                <strong>{model?.alerts_at_high?.false_alarms_per_hour ?? "—"}</strong>
                <small>per hour at High</small>
              </div>
              <div className="report-stat">
                <span>Median lead time</span>
                <strong>{model?.alerts_at_high?.median_lead_minutes ?? "—"}</strong>
                <small>minutes before failure</small>
              </div>
              <div className="report-stat">
                <span>Unseen scenario PR-AUC</span>
                <strong>{unseen.length ? `${Math.min(...unseen).toFixed(2)}–${Math.max(...unseen).toFixed(2)}` : "—"}</strong>
                <small>leave-one-type-out</small>
              </div>
            </div>
            <div className="model-quality-grid">
              <div>
                <h3 className="subheading">Reliability curve</h3>
                <ReliabilityChart curve={report.reliability_curve || []} height={210} />
                <p className="section-footnote">Predicted risk versus observed failure rate by bucket. Closer bars and line mean better calibration.</p>
              </div>
              <div>
                <h3 className="subheading">Baseline comparison</h3>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th>PR-AUC</th>
                        <th>Brier</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>This model</td>
                        <td>{model?.pr_auc}</td>
                        <td>{model?.brier}</td>
                      </tr>
                      <tr>
                        <td>Logistic regression</td>
                        <td>{baselines?.logistic_regression?.pr_auc ?? "—"}</td>
                        <td>{baselines?.logistic_regression?.brier ?? "—"}</td>
                      </tr>
                      <tr>
                        <td>Static max-utilisation rule</td>
                        <td>{baselines?.["static_threshold_rule(max util)"]?.pr_auc ?? "—"}</td>
                        <td>{baselines?.["static_threshold_rule(max util)"]?.brier ?? "—"}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="card-note">
                  <Icon name="info" size={14} /> On failure types the model never saw in training, accuracy drops. Treat absolute numbers as a demo of the
                  pipeline until retrained on real labelled incidents.
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="chart-skeleton">
            <Skeleton height={180} />
          </div>
        )}
      </Card>
    </>
  );
}
