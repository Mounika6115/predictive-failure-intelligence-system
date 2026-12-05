import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Badge,
  Card,
  DefinitionRow,
  EmptyState,
  ErrorState,
  InlineMarkdown,
  PageHeader,
  ProgressBar,
  RiskBadge,
  SectionHeader,
  Skeleton,
} from "../components/ui/Primitives.jsx";
import Icon from "../components/ui/Icon.jsx";
import { useEndpoint, useExplanation } from "../api.js";
import { useLive } from "../context/LiveContext.jsx";
import { fmtPct, fmtProbability, isNum } from "../lib/format.js";
import { failureCategories, findSection, listItems, parseExplanation, proseText } from "../lib/insights.js";

function priorityFor(index, riskLevel) {
  if (riskLevel === "high") return index < 2 ? "P1" : "P2";
  if (riskLevel === "medium") return index === 0 ? "P2" : "P3";
  return "P3";
}

function priorityTone(priority) {
  return priority === "P1" ? "danger" : priority === "P2" ? "warn" : "neutral";
}

function ActionList({ items, riskLevel, kind }) {
  if (!items.length) {
    return <EmptyState compact icon="info" title={`No ${kind} returned`} description="The explanation did not include this section. Use the refresh action or open the raw narrative." />;
  }
  return (
    <ol className="action-list">
      {items.map((item, index) => {
        const priority = priorityFor(index, riskLevel);
        return (
          <li className="action-item" key={`${index}-${item.slice(0, 12)}`}>
            <span className={`action-priority tone-${priorityTone(priority)}`}>{priority}</span>
            <div className="action-copy">
              <span className="action-text">
                <InlineMarkdown text={item} />
              </span>
              <span className="action-source">
                {kind} {index + 1} · priority assigned from the current {riskLevel || "unknown"} risk level
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function Recommendations() {
  const { prediction } = useLive();
  const { data: explanation, loading, error, refresh } = useExplanation(prediction?.risk_level);
  const { data: similar } = useEndpoint("/api/incidents/similar?k=3", { interval: 30000 });
  const sections = useMemo(() => parseExplanation(explanation?.text), [explanation]);
  const why = findSection(sections, "why this might happen", "why");
  const dataShows = findSection(sections, "what the data shows", "data");
  const preventive = findSection(sections, "preventive actions", "actions", "recommend");
  const troubleshooting = findSection(sections, "troubleshooting");
  const related = findSection(sections, "related incidents", "similar past incidents", "similar incidents");
  const simple = findSection(sections, "in simple words", "simple words");
  const preventionItems = listItems(preventive?.lines || []);
  const troubleshootingItems = listItems(troubleshooting?.lines || []);
  const dataItems = listItems(dataShows?.lines || []);
  const factSheet = explanation?.fact_sheet;
  const riskLevel = prediction?.risk_level || "none";
  const categories = failureCategories(prediction);
  const incidents = explanation?.incidents?.length ? explanation.incidents : similar?.results || [];
  const generatedBy = explanation?.generated_by === "template" ? "Deterministic template" : explanation?.generated_by || "Loading";
  const warming = !prediction || prediction.status === "warming_up";

  return (
    <>
      <PageHeader
        eyebrow="Guidance layer"
        title="AI Recommendations"
        description="Root-cause hypotheses, preventive actions and troubleshooting steps grounded in the ML fact sheet and retrieved incident sources."
        actions={
          <>
            <Badge tone={explanation?.guardrail?.rejected ? "danger" : "ok"} icon="shield">
              {explanation?.guardrail?.rejected ? "Guardrail rejected LLM text" : "Number guardrail active"}
            </Badge>
            <Badge tone={explanation?.generated_by === "template" ? "neutral" : "purple"} icon="sparkles">
              {generatedBy}
            </Badge>
            <button className="btn btn-secondary btn-sm" type="button" onClick={refresh} disabled={loading}>
              <Icon name="refresh" size={14} className={loading ? "spin" : ""} /> Regenerate
            </button>
          </>
        }
      />

      {error && !explanation ? <ErrorState title="Recommendations unavailable" message={error} onRetry={refresh} /> : null}

      {warming ? (
        <Card>
          <EmptyState
            icon="clock"
            title="Recommendations are waiting for a prediction"
            description="The guidance layer is generated from the ML risk assessment. Once the first window is scored, the explanation and actions will appear here."
            action={
              <Link to="/monitoring" className="btn btn-secondary btn-sm">
                Inspect live telemetry
              </Link>
            }
          />
        </Card>
      ) : (
        <>
          <div className="recommendation-hero-grid">
            <Card className="recommendation-score-card">
              <SectionHeader title="Current assessment" subtitle="The only source of the numbers below" icon="brain" actions={<Badge tone="info">ML fact sheet</Badge>} />
              <div className="assessment-main">
                <div>
                  <span className="eyebrow">Failure probability</span>
                  <div className="assessment-probability">
                    {factSheet ? `${factSheet.failure_probability_pct}%` : fmtProbability(prediction.probability, 1)}
                  </div>
                  <RiskBadge level={riskLevel} />
                </div>
                <div className="assessment-rings">
                  <div className="assessment-ring">
                    <span>Confidence</span>
                    <strong>{factSheet ? `${factSheet.confidence_pct}%` : isNum(prediction.confidence) ? fmtPct(prediction.confidence * 100, 0) : "—"}</strong>
                  </div>
                  <div className="assessment-ring">
                    <span>Horizon</span>
                    <strong>{factSheet?.horizon_minutes ?? prediction.horizon_minutes} min</strong>
                  </div>
                </div>
              </div>
              <DefinitionRow label="Likely range" tone="info">
                {factSheet ? `${factSheet.interval_pct[0]}% – ${factSheet.interval_pct[1]}%` : `${fmtProbability(prediction.interval_low, 0)} – ${fmtProbability(prediction.interval_high, 0)}`}
              </DefinitionRow>
              <DefinitionRow label="Anomaly signal" tone={prediction.anomaly?.flag ? "danger" : "ok"}>
                {prediction.anomaly?.flag ? "Detected" : "Not detected"}
              </DefinitionRow>
              <DefinitionRow label="Explanation author">{generatedBy}</DefinitionRow>
              <div className="card-note">
                <Icon name="shield" size={14} /> The model calculates every probability. The LLM receives this fact sheet and may only explain it.
              </div>
            </Card>

            <Card className="span-8">
              <SectionHeader
                title="Possible root causes"
                subtitle="ML attribution combined with the explanation layer"
                icon="alertTriangle"
                actions={<Badge tone={riskLevel === "high" ? "danger" : riskLevel === "medium" ? "warn" : "ok"}>{riskLevel} risk</Badge>}
              />
              <div className="root-cause-layout">
                <div className="root-cause-copy">
                  <h3>Why this might happen</h3>
                  {why ? (
                    <p className="prose-lead">
                      <InlineMarkdown text={proseText(why.lines) || why.lines.join(" ")} />
                    </p>
                  ) : (
                    <p className="muted">No root-cause narrative was returned for this risk state.</p>
                  )}
                  {dataItems.length ? (
                    <div className="data-points">
                      <h4>What the data shows</h4>
                      <ul>
                        {dataItems.map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
                <div className="root-cause-factors">
                  {categories.length ? (
                    categories.map((category) => (
                      <div className="root-factor" key={category.key}>
                        <div className="root-factor-top">
                          <span>{category.label}</span>
                          <strong>{fmtPct(category.contribution * 100, 1)} pts</strong>
                        </div>
                        <ProgressBar value={(category.contribution / Math.max(categories[0].contribution, 0.01)) * 100} tone="danger" />
                        <small>{category.detail}</small>
                      </div>
                    ))
                  ) : (
                    <EmptyState compact icon="checkCircle" title="No dominant factor" description="No metric is materially driving the current risk." />
                  )}
                </div>
              </div>
            </Card>
          </div>

          <div className="recommendation-actions-grid">
            <Card className="span-7">
              <SectionHeader
                title="Preventive recommendations"
                subtitle="Ordered actions from the grounded explanation"
                icon="shield"
                actions={<Badge tone="neutral">{preventionItems.length} actions</Badge>}
              />
              {loading && !explanation ? (
                <div className="stack-skeleton">
                  <Skeleton height={52} />
                  <Skeleton height={52} />
                  <Skeleton height={52} />
                </div>
              ) : (
                <ActionList items={preventionItems} riskLevel={riskLevel} kind="Preventive action" />
              )}
              <div className="priority-note">
                <Icon name="info" size={14} />
                Priority is assigned by the UI from the current ML risk level and action order. The model does not invent priority numbers.
              </div>
            </Card>

            <Card className="span-5">
              <SectionHeader title="Troubleshooting steps" subtitle="Diagnostic sequence to run now" icon="wrench" />
              {troubleshootingItems.length ? (
                <ActionList items={troubleshootingItems} riskLevel={riskLevel} kind="Troubleshooting step" />
              ) : (
                <EmptyState compact icon="wrench" title="No troubleshooting steps" description="No diagnostic sequence was returned for the current low-risk state." />
              )}
              <div className="card-note">
                <Icon name="shield" size={14} /> Treat these as advisory. Confirm against live telemetry and your operational runbooks before changing production.
              </div>
            </Card>
          </div>

          <div className="recommendation-support-grid">
            <Card className="span-7">
              <SectionHeader
                title="Supporting incident references"
                subtitle="Retrieved sources behind the guidance"
                icon="book"
                actions={
                  <Link to="/incidents" className="text-link">
                    Open library <Icon name="arrowRight" size={14} />
                  </Link>
                }
              />
              {incidents.length ? (
                <div className="support-list">
                  {incidents.map((incident) => (
                    <Link
                      to={`/incidents?incident=${encodeURIComponent(incident.doc_id)}`}
                      className="support-row"
                      key={incident.doc_id}
                    >
                      <span className="support-id">{incident.doc_id}</span>
                      <span className="support-copy">
                        <strong>{incident.title}</strong>
                        <small>
                          {incident.section} · match {Math.round(incident.score * 100)}% · {incident.source}
                        </small>
                      </span>
                      <Badge tone={incident.synthetic ? "purple" : "info"}>{incident.synthetic ? "synthetic" : incident.type}</Badge>
                      <Icon name="arrowUpRight" size={15} />
                    </Link>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon="book"
                  title="No retrieved references"
                  description="References appear when the retriever finds a close match for the current risk pattern."
                />
              )}
              {related ? (
                <div className="related-note">
                  <strong>Relation to current condition</strong>
                  <p>
                    <InlineMarkdown text={related.lines.join(" ")} />
                  </p>
                </div>
              ) : null}
            </Card>

            <Card className="span-5">
              <SectionHeader title="Plain-language summary" subtitle="For non-specialist stakeholders" icon="info" />
              <div className="plain-language-card">
                <Icon name="sparkles" size={22} />
                <p>
                  {simple ? (
                    <InlineMarkdown text={proseText(simple.lines) || simple.lines.join(" ")} />
                  ) : (
                    "No simplified summary is available for the current risk state."
                  )}
                </p>
              </div>
              <div className="guardrail-detail">
                <div className="guardrail-detail-head">
                  <Icon name="shield" size={16} />
                  <strong>Fact-sheet guardrail</strong>
                  <Badge tone={explanation?.guardrail?.rejected ? "danger" : "ok"}>
                    {explanation?.guardrail?.rejected ? "Rejected" : explanation?.guardrail?.checked ? "Passed" : "Not needed"}
                  </Badge>
                </div>
                <p>
                  {explanation?.guardrail?.rejected
                    ? `The LLM introduced numbers outside the fact sheet (${explanation.guardrail.offending.join(", ") || "unknown"}). The deterministic template is shown instead.`
                    : "Every number in the narrative is validated against the ML fact sheet. Invented percentages or ETAs are rejected."}
                </p>
              </div>
              <div className="provenance-mini">
                <span>
                  <Icon name="cpu" size={14} /> ML probabilities
                </span>
                <span>
                  <Icon name="sparkles" size={14} /> {generatedBy}
                </span>
                <span>
                  <Icon name="book" size={14} /> {incidents.length} sources
                </span>
              </div>
            </Card>
          </div>

          <div className="recommendation-disclaimer">
            <Icon name="info" size={15} />
            <span>
              Recommendations are generated from a model trained on synthetic failures and a small synthetic incident corpus. Use them as a demonstration
              of the pipeline; validate against real production evidence before acting.
            </span>
          </div>
        </>
      )}
    </>
  );
}
