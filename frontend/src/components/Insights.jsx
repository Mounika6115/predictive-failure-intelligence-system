import React from "react";

function renderMarkdown(text) {
  // tiny renderer: **bold** only, everything else stays as plain pre-wrapped text
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : <React.Fragment key={i}>{part}</React.Fragment>);
}

export function Factors({ prediction }) {
  const f = prediction?.top_factors ?? [];
  const max = Math.max(...f.map((x) => x.contribution), 0.01);
  return (
    <section className="panel">
      <h2>Why the model thinks so</h2>
      {!prediction || prediction.status ? <p className="empty">Waiting for the first prediction.</p>
        : f.length === 0 ? <p className="empty">No single metric stands out. Behaviour looks normal.</p>
        : f.map((x) => (
          <div className="factor" key={x.metric}>
            <div>{x.text}</div>
            <div className="note">trend {x.trend_per_min > 0 ? "+" : ""}{x.trend_per_min} per minute, removing it lowers risk by {(x.contribution * 100).toFixed(1)} points</div>
            <div className="meter"><i style={{ width: `${(x.contribution / max) * 100}%` }} /></div>
          </div>))}
      <p className="note" style={{ marginTop: 10 }}>Measured by resetting each metric to its normal value and re-running the model.</p>
    </section>
  );
}

export function Explanation({ data, loading }) {
  return (
    <section className="panel">
      <h2>Explanation and recommendations</h2>
      {!data || data.status === "warming_up" ? <p className="empty">Available after the first prediction.</p> : (
        <>
          <div className="note" style={{ marginBottom: 8 }}>
            Written by <span className="badge">{data.generated_by === "template" ? "built-in template (no LLM running)" : data.generated_by}</span>
            {data.guardrail?.rejected && <span className="badge high" style={{ marginLeft: 6 }}>LLM output rejected: invented numbers</span>}
            {loading && " · updating"}
          </div>
          <div className="explain">{renderMarkdown(data.text)}</div>
        </>
      )}
    </section>
  );
}

export function Incidents({ data }) {
  const list = data?.incidents ?? [];
  return (
    <section className="panel">
      <h2>Similar past incidents</h2>
      {list.length === 0 ? <p className="empty">Shown when a risk pattern is detected.</p> : list.map((i) => (
        <div className="incident" key={i.doc_id}>
          <div><b>{i.doc_id}</b> {i.title} {i.synthetic && <span className="badge synthetic">synthetic</span>}</div>
          <div className="src">{i.source} · section: {i.section} · match {(i.score * 100).toFixed(0)}%</div>
          <p>{i.snippet}…</p>
        </div>))}
    </section>
  );
}

export function Alerts({ alerts }) {
  return (
    <section className="panel">
      <h2>Alerts</h2>
      {alerts.length === 0 ? <p className="empty">No alerts yet.</p> : alerts.slice(0, 8).map((a, i) => (
        <div className={`alert ${a.level}`} key={i}>
          <div className="when">{new Date(a.ts * 1000).toLocaleTimeString()} · {a.source}</div>
          {a.message}
        </div>))}
    </section>
  );
}

export function ModelReport({ report }) {
  if (!report) return null;
  const m = report.model, b = report.baselines;
  return (
    <section className="panel">
      <h2>How good is the model?</h2>
      <p className="note"><span className="badge synthetic">synthetic data</span> {report.data_provenance}</p>
      <table className="rep">
        <thead><tr><th>Method</th><th>PR-AUC</th><th>Calibration error (Brier)</th></tr></thead>
        <tbody>
          <tr><td>This model</td><td>{m.pr_auc}</td><td>{m.brier}</td></tr>
          <tr><td>Logistic regression</td><td>{b.logistic_regression.pr_auc}</td><td>{b.logistic_regression.brier}</td></tr>
          <tr><td>Fixed threshold (90%)</td><td>{b["static_threshold_rule(max util)"].pr_auc}</td><td>{b["static_threshold_rule(max util)"].brier}</td></tr>
        </tbody>
      </table>
      <p className="note" style={{ marginTop: 8 }}>
        At the High cut-off: precision {m.at_high.precision}, recall {m.at_high.recall}, {m.alerts_at_high.false_alarms_per_hour} false alarms per hour,
        median warning {m.alerts_at_high.median_lead_minutes} minutes before failure. On a failure type it never saw in training,
        accuracy drops (PR-AUC {Math.min(...Object.values(report.unseen_scenario_pr_auc))} to {Math.max(...Object.values(report.unseen_scenario_pr_auc))}).
      </p>
    </section>
  );
}
